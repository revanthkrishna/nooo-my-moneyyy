'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '../src');
const R = require('../src/rules.js');
const plain = (x) => JSON.parse(JSON.stringify(x));

/** content.js loaded with a stubbed chrome and a page that is still loading (so no DOM is touched). */
function contentScript() {
  const sent = [];
  const handlers = {};
  const window = { addEventListener: (type, fn) => (handlers[type] = fn) };
  const ctx = vm.createContext({
    window,
    document: { readyState: 'loading', addEventListener: () => {} },
    location: { href: 'https://shop.example/product' },
    console: { debug: () => {} },
    setTimeout: () => 0,
    chrome: {
      runtime: {
        id: 'x',
        sendMessage: (msg) => (sent.push(plain(msg)), Promise.resolve()),
        onMessage: { addListener: (fn) => (handlers.runtime = fn) },
      },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(SRC, 'rules.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'content.js'), 'utf8'), ctx);
  const post = (data, source = window) => handlers.message({ data, source });
  const fromWorker = (msg) => handlers.runtime(msg, {}, () => {});
  return { sent, post, window, fromWorker };
}

const fromHook = (signal) => ({ __purchaseHands: true, type: 'signal', signal });

test("the payment sheet signal from page-hook is passed on, known fields only, once per page", () => {
  const c = contentScript();
  const sheet = { type: 'payment_sheet', detail: 'd'.repeat(300), value: 5, currency: 'usd', orderId: 7, extra: 'no' };
  c.post(fromHook(sheet));
  c.post(fromHook({ ...sheet, detail: 'opened again' }));
  assert.deepStrictEqual(c.sent, [{
    type: 'signal',
    signal: { type: 'payment_sheet', detail: 'd'.repeat(100), orderId: '7', value: 5, currency: 'USD' },
    url: 'https://shop.example/product',
  }]);
});

test('messages not from page-hook, from other windows, or of other types are ignored', () => {
  const c = contentScript();
  c.post(fromHook({ type: 'payment_sheet' }), {}); // another window
  c.post({ type: 'signal', signal: { type: 'payment_sheet' } }); // no tag
  c.post({ __purchaseHands: 'true', type: 'signal', signal: { type: 'payment_sheet' } });
  c.post({ __purchaseHands: true, type: 'other', signal: { type: 'payment_sheet' } });
  c.post(fromHook({ type: 'analytics_purchase' })); // after-purchase is off
  c.post(fromHook({ type: 'payment_field' })); // content.js finds those itself
  c.post(null);
  c.post('text');
  assert.deepStrictEqual(c.sent, []);
});

test('isCardField reads the label only when the other attributes leave it open', () => {
  let reads = 0;
  const attrs = (a, label = '') => ({ ...a, get label() { reads++; return label; } });
  assert.ok(R.isCardField(attrs({ autocomplete: 'cc-number' })));
  assert.ok(R.isCardField(attrs({ name: 'card_number' })));
  assert.ok(R.isCardField(attrs({ placeholder: '1234 1234 1234 1234' })));
  assert.strictEqual(reads, 0);
  assert.ok(R.isCardField(attrs({ name: 'pan' }, 'Card number')));
  assert.ok(!R.isCardField(attrs({ name: 'email' }, 'Email')));
  assert.strictEqual(reads, 2);
});

test('a single-page app changing its URL lets a signal be sent again (the worker decides)', () => {
  const c = contentScript();
  c.post(fromHook({ type: 'payment_sheet', detail: 'payment sheet' }));
  c.fromWorker({ type: 'rescan' });
  c.post(fromHook({ type: 'payment_sheet', detail: 'payment sheet' }));
  assert.strictEqual(c.sent.length, 2);
});
