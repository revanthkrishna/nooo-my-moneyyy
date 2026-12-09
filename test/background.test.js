'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '../src');
const plain = (x) => JSON.parse(JSON.stringify(x)); // objects made inside the vm have its prototypes

/** An async key-value store like chrome.storage.*: every call resolves a few turns later. */
function fakeStorage() {
  const data = {};
  const later = (fn) => new Promise((r) => setImmediate(() => r(fn())));
  return {
    data,
    get: (defaults) => later(() => Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, k in data ? structuredClone(data[k]) : d]))),
    set: (items) => later(() => void Object.assign(data, structuredClone(items))),
    remove: (key) => later(() => void delete data[key]),
  };
}

/** background.js loaded with a stubbed chrome; returns its listeners and what it did. */
function worker() {
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => (listeners[name] = fn) });
  const sent = [];
  const logs = [];
  const chrome = {
    runtime: {
      onInstalled: on('installed'),
      onMessage: on('message'),
      OnInstalledReason: { INSTALL: 'install' },
      getURL: (p) => 'chrome-extension://x/' + p,
    },
    tabs: {
      onUpdated: on('updated'),
      onRemoved: on('removed'),
      sendMessage: (tabId, msg, opts) => (sent.push({ tabId, msg, opts }), Promise.resolve()),
      create: () => Promise.resolve(),
      get: () => Promise.reject(new Error('no tab')),
    },
    storage: { session: fakeStorage(), local: fakeStorage() },
  };
  const ctx = vm.createContext({
    chrome,
    console: { debug: (...args) => logs.push(args) },
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    TextDecoder,
    structuredClone,
  });
  ctx.importScripts = (file) => vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'background.js'), 'utf8'), ctx);
  const celebrations = () => sent.filter((s) => s.msg.type === 'celebrate');
  return { listeners, sent, logs, celebrations, session: chrome.storage.session.data };
}

const settle = () => new Promise((r) => setTimeout(r, 30));
const URL1 = 'https://shop.example/checkout';
const signal = (type, detail = 'card number field') => ({ type: 'signal', signal: { type, detail }, url: URL1 });
const sender = (frameId = 0, id = 1) => ({ tab: { id, url: URL1 }, frameId });

test('a card field signal from the top frame starts a checkout and plays', async () => {
  const w = worker();
  w.listeners.message(signal('payment_field'), sender());
  await settle();
  assert.deepStrictEqual(plain(w.celebrations().map((s) => [s.tabId, s.msg, s.opts])), [[1, { type: 'celebrate' }, { frameId: 0 }]]);
  assert.strictEqual(w.session['checkout:1'].site, 'shop.example');
});

test('signals from frames other than the top one, and unknown types, are ignored', async () => {
  const w = worker();
  w.listeners.message(signal('payment_field'), sender(3));
  w.listeners.message(signal('analytics_purchase'), sender());
  w.listeners.message(signal('made_up'), sender());
  w.listeners.message({ type: 'other', signal: { type: 'payment_field' } }, sender());
  w.listeners.message(signal('payment_field'), { frameId: 0 });
  w.listeners.message(null, sender());
  await settle();
  assert.deepStrictEqual(w.sent, []);
  assert.deepStrictEqual(plain(w.session), {});
});

test("a signal's detail is cut to 100 characters", async () => {
  const w = worker();
  w.listeners.message(signal('payment_sheet', 'x'.repeat(500)), sender());
  await settle();
  const line = w.logs.find((args) => args[1] === 'tab' && args[3] === 'payment_sheet');
  assert.strictEqual(line[4], 'x'.repeat(100));
});

test("a tab's events are handled in order: a page change and a signal together play once", async () => {
  const w = worker();
  w.listeners.updated(1, { url: URL1 });
  w.listeners.message(signal('payment_field'), sender());
  w.listeners.message(signal('payment_sheet'), sender());
  await settle();
  assert.strictEqual(w.celebrations().length, 1);
  const order = w.logs.filter((a) => a[1] === 'tab').map((a) => a[3] + ' ' + a[5]);
  assert.deepStrictEqual(order, [
    'checkout_page → new checkout, play',
    'payment_field (same checkout)',
    'payment_sheet (same checkout)',
  ]);
});

test('closing a tab forgets its checkout, even with an event still being handled', async () => {
  const w = worker();
  w.listeners.message(signal('payment_field'), sender());
  w.listeners.removed(1);
  await settle();
  assert.strictEqual(w.session['checkout:1'], undefined);
  // a tab that reuses the id starts afresh
  w.listeners.message(signal('payment_field'), sender());
  await settle();
  assert.strictEqual(w.celebrations().length, 2);
});

test('a play the page never showed is handed to the next page (a script redirect)', async () => {
  const w = worker();
  w.listeners.message(signal('payment_field'), sender());
  await settle();
  w.listeners.updated(1, { url: 'https://shop.example/checkout/pay' });
  await settle();
  assert.strictEqual(w.celebrations().length, 2);
});

test('once the page says it played, the next page gets nothing', async () => {
  const w = worker();
  w.listeners.message(signal('payment_field'), sender());
  await settle();
  w.listeners.message({ type: 'played' }, sender());
  w.listeners.updated(1, { url: 'https://shop.example/checkout/pay' });
  await settle();
  assert.strictEqual(w.celebrations().length, 1);
});
