'use strict';

const SIGNAL_LABELS = {
  analytics_purchase: 'analytics event',
  shopify_checkout: 'Shopify order',
  platform_url: 'checkout page',
  url_keyword: 'URL',
  confirmation_text: 'page text',
  order_number: 'order number',
};

const STATUS_LABELS = {
  muted: 'muted site',
  disabled: 'paused',
};

const TEST_AMOUNTS = [
  [4.99, 'USD'],
  [42.5, 'USD'],
  [249, 'EUR'],
  [1299, 'INR'],
];

const $ = (id) => document.getElementById(id);

function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
  } catch (e) {
    return '';
  }
}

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
    if (STATUS_LABELS[item.status]) {
      const badge = document.createElement('span');
      badge.className = 'status';
      badge.textContent = STATUS_LABELS[item.status];
      host.appendChild(badge);
    }
    const amount = document.createElement('span');
    amount.className = 'amount';
    amount.textContent = formatAmount(item.amount, item.currency);
    top.append(host, amount);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const signals = (item.signals || []).map((s) => SIGNAL_LABELS[s] || s).join(' · ');
    meta.textContent = timeAgo(item.ts) + (signals ? ' · via ' + signals : '');

    li.append(top, meta);
    list.appendChild(li);
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = tab ? hostOf(tab.url || '') : '';
  const stored = await chrome.storage.local.get({ enabled: true, mutedHosts: [], history: [] });

  $('enabled').checked = stored.enabled;
  $('enabled').addEventListener('change', (e) => chrome.storage.local.set({ enabled: e.target.checked }));

  if (host) {
    $('mute-row').hidden = false;
    $('mute-host').textContent = host;
    $('muted').checked = stored.mutedHosts.includes(host);
    $('muted').addEventListener('change', async (e) => {
      const { mutedHosts } = await chrome.storage.local.get({ mutedHosts: [] });
      const next = mutedHosts.filter((h) => h !== host);
      if (e.target.checked) next.push(host);
      await chrome.storage.local.set({ mutedHosts: next });
    });
  }

  $('test').addEventListener('click', async () => {
    $('test-error').hidden = true;
    const [amount, currency] = TEST_AMOUNTS[Math.floor(Math.random() * TEST_AMOUNTS.length)];
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'celebrate', test: true, amount, currency, host }, { frameId: 0 });
      window.close();
    } catch (e) {
      $('test-error').hidden = false;
    }
  });

  $('clear').addEventListener('click', async () => {
    await chrome.storage.local.set({ history: [] });
    renderHistory([]);
  });

  renderHistory(stored.history);
}

init();
