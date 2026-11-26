'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/rules.js');
const { parseDataLayerItem } = require('../src/page-hook.js');

const types = (signals) => signals.map((s) => s.type);

test('urlSignals: known store platforms', () => {
  assert.deepEqual(types(R.urlSignals('https://shop.example.com/checkouts/c/abc123/thank-you')), ['platform_url']);
  assert.deepEqual(types(R.urlSignals('https://shop.example.com/12345/checkouts/abc123/thank_you')), ['platform_url']);
  assert.deepEqual(types(R.urlSignals('https://store.example/checkout/order-received/1042/?key=wc_order_x')), ['platform_url']);
  assert.deepEqual(types(R.urlSignals('https://www.amazon.com/gp/buy/thankyou/handlers/display.html?purchaseId=1')), ['platform_url']);
  assert.deepEqual(types(R.urlSignals('https://store.example/checkout/onepage/success/')), ['platform_url']);
});

test('urlSignals: generic confirmation keywords', () => {
  assert.deepEqual(types(R.urlSignals('https://example.com/thank-you')), ['url_keyword']);
  assert.deepEqual(types(R.urlSignals('https://example.com/order-confirmation?id=9')), ['url_keyword']);
  assert.deepEqual(types(R.urlSignals('https://example.com/checkout/success')), ['url_keyword']);
});

test('urlSignals: ordinary pages and non-web URLs give nothing', () => {
  assert.deepEqual(R.urlSignals('https://example.com/products/shoes'), []);
  assert.deepEqual(R.urlSignals('https://example.com/checkout'), []);
  assert.deepEqual(R.urlSignals('https://example.com/cart'), []);
  assert.deepEqual(R.urlSignals('chrome://extensions'), []);
  assert.deepEqual(R.urlSignals('not a url'), []);
});

test('textSignals: confirmation phrase and order number', () => {
  const s = R.textSignals('Thank you for your order!\nOrder number: #10482\nWe’ll email you when it ships.');
  assert.deepEqual(types(s), ['confirmation_text', 'order_number']);
  assert.equal(s[1].orderId, '10482');
  assert.deepEqual(types(R.textSignals('We’ve received your order. Confirmation no. AB-77812')), [
    'confirmation_text',
    'order_number',
  ]);
});

test('textSignals: no false order number from words', () => {
  assert.deepEqual(R.textSignals('Order now and get free shipping. Order ID required'), []);
  assert.deepEqual(R.textSignals('Thanks for subscribing to our newsletter'), []);
});

test('parseAnalyticsHit: GA4 purchase in query string', () => {
  const s = R.parseAnalyticsHit(
    'https://region1.google-analytics.com/g/collect?v=2&tid=G-ABC&en=purchase&cu=USD&ep.transaction_id=T-1&epn.value=42.99'
  );
  assert.equal(s.type, 'analytics_purchase');
  assert.equal(s.detail, 'Google Analytics 4');
  assert.equal(s.orderId, 'T-1');
  assert.equal(s.value, 42.99);
  assert.equal(s.currency, 'USD');
});

test('parseAnalyticsHit: GA4 batched events in body', () => {
  const s = R.parseAnalyticsHit(
    'https://www.google-analytics.com/g/collect?v=2&tid=G-ABC&cu=EUR',
    'en=page_view\nen=purchase&ep.transaction_id=55&epn.value=249'
  );
  assert.equal(s.value, 249);
  assert.equal(s.currency, 'EUR');
  assert.equal(s.orderId, '55');
});

test('parseAnalyticsHit: GA4 non-purchase events are ignored', () => {
  assert.equal(R.parseAnalyticsHit('https://www.google-analytics.com/g/collect?v=2&en=add_to_cart'), null);
  assert.equal(R.parseAnalyticsHit('https://www.google-analytics.com/g/collect?v=2', 'en=begin_checkout'), null);
});

test('parseAnalyticsHit: Meta Pixel', () => {
  const s = R.parseAnalyticsHit('https://www.facebook.com/tr/?id=1&ev=Purchase&cd[value]=19.5&cd[currency]=GBP');
  assert.equal(s.detail, 'Meta Pixel');
  assert.equal(s.value, 19.5);
  assert.equal(s.currency, 'GBP');
  assert.equal(R.parseAnalyticsHit('https://www.facebook.com/tr/?id=1&ev=PageView'), null);
  const post = R.parseAnalyticsHit('https://www.facebook.com/tr/', 'id=1&ev=Purchase&cd%5Bvalue%5D=7');
  assert.equal(post.value, 7);
});

test('parseAnalyticsHit: TikTok and Pinterest', () => {
  const tt = R.parseAnalyticsHit(
    'https://analytics.tiktok.com/api/v2/pixel',
    JSON.stringify({ event: 'CompletePayment', properties: { value: 30, currency: 'USD' } })
  );
  assert.equal(tt.detail, 'TikTok Pixel');
  assert.equal(tt.value, 30);
  const batch = R.parseAnalyticsHit(
    'https://analytics.tiktok.com/api/v2/pixel/batch',
    JSON.stringify({ batch: [{ event: 'ViewContent' }, { event: 'CompletePayment', properties: { value: 5 } }] })
  );
  assert.equal(batch.value, 5);
  assert.equal(
    R.parseAnalyticsHit('https://analytics.tiktok.com/api/v2/pixel', JSON.stringify({ event: 'AddToCart' })),
    null
  );

  const pin = R.parseAnalyticsHit(
    'https://ct.pinterest.com/v3/?tid=1&event=checkout&ed=' +
      encodeURIComponent(JSON.stringify({ value: 12, currency: 'CAD', order_id: 'P9' }))
  );
  assert.equal(pin.detail, 'Pinterest Tag');
  assert.equal(pin.orderId, 'P9');
  assert.equal(R.parseAnalyticsHit('https://ct.pinterest.com/v3/?tid=1&event=pagevisit'), null);
});

test('parseAnalyticsHit: unrelated hosts', () => {
  assert.equal(R.parseAnalyticsHit('https://evil.example/g/collect?en=purchase'), null);
  assert.equal(R.parseAnalyticsHit('https://notfacebook.com/tr?ev=Purchase'), null);
});

test('score: one strong signal is enough', () => {
  for (const type of ['analytics_purchase', 'shopify_checkout', 'platform_url']) {
    assert.ok(R.score([{ type }]) >= R.THRESHOLD, type);
  }
});

test('score: generic clues need URL + text + order number together', () => {
  const url = { type: 'url_keyword' };
  const text = { type: 'confirmation_text' };
  const order = { type: 'order_number' };
  assert.ok(R.score([url, text, order]) >= R.THRESHOLD);
  assert.ok(R.score([text, order]) < R.THRESHOLD);
  assert.ok(R.score([url, text]) < R.THRESHOLD);
  assert.ok(R.score([url, order]) < R.THRESHOLD);
});

test('score: repeating the same signal type does not add up', () => {
  const text = { type: 'confirmation_text' };
  assert.equal(R.score([text, text, text]), R.score([text]));
});

test('summarize: prefers the strongest signal for amount and order id', () => {
  const s = R.summarize([
    { type: 'order_number', orderId: '999' },
    { type: 'analytics_purchase', orderId: 'T-1', value: 10, currency: 'USD' },
    { type: 'url_keyword' },
  ]);
  assert.equal(s.orderId, 'T-1');
  assert.equal(s.amount, 10);
  assert.equal(s.currency, 'USD');
  assert.deepEqual(s.types, ['analytics_purchase', 'url_keyword', 'order_number']);
});

test('dedupeKeys: keeps the query (Amazon reuses one path) and adds the order', () => {
  assert.deepEqual(R.dedupeKeys('https://www.amazon.com/gp/buy/thankyou?purchaseId=1#x', 'A1'), [
    'url:https://www.amazon.com/gp/buy/thankyou?purchaseId=1',
    'order:amazon.com:A1',
  ]);
});

test('parseDataLayerItem: GA4 dataLayer purchase', () => {
  const s = parseDataLayerItem({
    event: 'purchase',
    ecommerce: { transaction_id: 'T-9', value: '59.90', currency: 'USD', items: [] },
  });
  assert.deepEqual(s, { detail: 'dataLayer event "purchase"', orderId: 'T-9', value: 59.9, currency: 'USD' });
});

test('parseDataLayerItem: gtag arguments object', () => {
  const args = (function () {
    return arguments;
  })('event', 'purchase', { transaction_id: 'G-1', value: 12, currency: 'EUR' });
  const s = parseDataLayerItem(args);
  assert.equal(s.orderId, 'G-1');
  assert.equal(s.value, 12);
});

test('parseDataLayerItem: Universal Analytics enhanced ecommerce', () => {
  const s = parseDataLayerItem({
    ecommerce: { currencyCode: 'GBP', purchase: { actionField: { id: 'UA-5', revenue: '33.00' } } },
  });
  assert.equal(s.orderId, 'UA-5');
  assert.equal(s.value, 33);
  assert.equal(s.currency, 'GBP');
});

test('parseDataLayerItem: ignores everything else', () => {
  assert.equal(parseDataLayerItem({ event: 'gtm.js' }), null);
  assert.equal(parseDataLayerItem({ event: 'add_to_cart', ecommerce: { value: 5 } }), null);
  assert.equal(parseDataLayerItem(['config', 'G-ABC']), null);
  assert.equal(parseDataLayerItem(null), null);
});
