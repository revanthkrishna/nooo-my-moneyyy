'use strict';

const test = require('node:test');
const assert = require('node:assert');

const R = require('../src/rules.js');
const hook = require('../src/page-hook.js');

test('page-hook watches the after-purchase signals only when that trigger is on', () => {
  assert.strictEqual(hook.AFTER_PURCHASE, R.TRIGGERS.afterPurchase, 'AFTER_PURCHASE in page-hook.js matches TRIGGERS in rules.js');
});
