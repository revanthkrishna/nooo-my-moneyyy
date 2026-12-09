'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const R = require('../src/rules.js');
const hook = require('../src/page-hook.js');

const source = fs.readFileSync(path.join(__dirname, '../src/page-hook.js'), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

test('page-hook watches the after-purchase signals only when that trigger is on', () => {
  assert.strictEqual(hook.AFTER_PURCHASE, R.TRIGGERS.afterPurchase, 'AFTER_PURCHASE in page-hook.js matches TRIGGERS in rules.js');
});

/** A page with the payment-sheet APIs, page-hook.js run in it. */
function page({ show, begin } = {}) {
  class PaymentRequest {}
  PaymentRequest.prototype.show = show || function (...args) {
    return { self: this, args };
  };
  class ApplePaySession {}
  ApplePaySession.prototype.begin = begin || function () {
    return 'began';
  };
  const posted = [];
  const listeners = [];
  const window = {
    PaymentRequest,
    ApplePaySession,
    postMessage: (msg, origin) => posted.push({ msg: plain(msg), origin }),
    addEventListener: (type) => listeners.push('window ' + type),
  };
  const document = { addEventListener: (type) => listeners.push('document ' + type) };
  const ctx = vm.createContext({ window, document });
  vm.runInContext(source, ctx);
  return { ctx, window, PaymentRequest, ApplePaySession, posted, listeners };
}

const SIGNAL = { __purchaseHands: true, type: 'signal', signal: { type: 'payment_sheet', detail: 'payment sheet' } };

test('the payment sheet still gets its own this, arguments and result', () => {
  const { PaymentRequest } = page();
  const req = new PaymentRequest();
  const arg = { total: 1 };
  const result = req.show(arg, 'two');
  assert.strictEqual(result.self, req);
  assert.strictEqual(result.args.length, 2);
  assert.strictEqual(result.args[0], arg);
  assert.strictEqual(result.args[1], 'two');
});

test('opening the payment sheet posts exactly one message to the content script', () => {
  const { PaymentRequest, ApplePaySession, posted } = page();
  new PaymentRequest().show();
  assert.deepStrictEqual(posted, [{ msg: SIGNAL, origin: '*' }]);
  assert.strictEqual(new ApplePaySession().begin(), 'began');
  assert.deepStrictEqual(posted[1], { msg: { ...SIGNAL, signal: { type: 'payment_sheet', detail: 'Apple Pay sheet' } }, origin: '*' });
  assert.strictEqual(posted.length, 2);
});

test("the payment sheet's own errors still reach the page", () => {
  const boom = new Error('not allowed');
  const { PaymentRequest } = page({ show() { throw boom; } });
  assert.throws(() => new PaymentRequest().show(), (e) => e === boom);
  const rejected = Promise.reject(boom);
  rejected.catch(() => {});
  const { PaymentRequest: P2 } = page({ show: () => rejected });
  assert.strictEqual(new P2().show(), rejected, 'the same promise, rejection and all');
});

test('a failing postMessage never breaks the payment', () => {
  const { window, PaymentRequest } = page();
  window.postMessage = () => { throw new Error('no'); };
  assert.ok(new PaymentRequest().show());
});

test('running twice never wraps twice', () => {
  const { ctx, PaymentRequest, ApplePaySession, posted } = page();
  const show = PaymentRequest.prototype.show;
  const begin = ApplePaySession.prototype.begin;
  vm.runInContext(source, ctx);
  assert.strictEqual(PaymentRequest.prototype.show, show);
  assert.strictEqual(ApplePaySession.prototype.begin, begin);
  new PaymentRequest().show();
  assert.strictEqual(posted.length, 1);
});

test('with after-purchase off, dataLayer and Shopify are left alone', () => {
  const { window, listeners } = page();
  assert.strictEqual(Object.getOwnPropertyDescriptor(window, 'dataLayer'), undefined);
  assert.deepStrictEqual(listeners, []);
});
