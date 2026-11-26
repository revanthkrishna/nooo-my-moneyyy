'use strict';

// Testing panel: play the animation on demand and see what was detected.

const SIGNAL_LABELS = {
  analytics_purchase: 'analytics event',
  shopify_checkout: 'Shopify order',
  platform_url: 'checkout page URL',
  url_keyword: 'URL keyword',
  confirmation_text: 'page text',
  order_number: 'order number',
};

// Amounts chosen to show 1, 2, 3 and 4 bills.
const TEST_AMOUNTS = [4.99, 42.5, 249, 1299];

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
    const signals = (item.signals || []).map((s) => SIGNAL_LABELS[s] || s).join(' · ');
    meta.textContent = timeAgo(item.ts) + (signals ? ' · ' + signals : '');

    li.append(top, meta);
    list.appendChild(li);
  }
}

let nextTest = 0;

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { history } = await chrome.storage.local.get({ history: [] });

  $('test').addEventListener('click', async () => {
    $('test-error').hidden = true;
    const amount = TEST_AMOUNTS[nextTest++ % TEST_AMOUNTS.length];
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'celebrate', amount }, { frameId: 0 });
    } catch (e) {
      $('test-error').hidden = false;
    }
  });

  $('clear').addEventListener('click', async () => {
    await chrome.storage.local.set({ history: [], seen: {} });
    renderHistory([]);
  });

  renderHistory(history);
}

init();
