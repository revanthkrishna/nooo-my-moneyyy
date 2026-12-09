'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/rules.js');

const isCheckoutUrl = (url) => R.checkoutSignals(url).length > 0;

/**
 * Runs a tab through a list of steps the way the background worker does, and returns how many
 * times the animation played. A step is a URL (the tab moved there) or { signal, url } (a card
 * field or payment sheet showed up on that page).
 */
function journey(steps) {
  let state = null;
  let plays = 0;
  const signal = (url) => {
    const r = R.checkoutOnSignal(state, url);
    state = r.state;
    if (r.play) plays++;
  };
  for (const step of steps) {
    if (typeof step === 'string') {
      state = R.checkoutOnPage(state, step);
      R.checkoutSignals(step).forEach(() => signal(step));
    } else {
      signal(step.url);
    }
  }
  return plays;
}

test('the after-purchase trigger is off and the before-purchase one is on', () => {
  assert.equal(R.TRIGGERS.beforePurchase, true);
  assert.equal(R.TRIGGERS.afterPurchase, false);
});

test('checkout URLs: platforms and plain /checkout paths', () => {
  assert.ok(isCheckoutUrl('https://shop.example.com/checkouts/cn/Z2NwLXVzLWVhc3Qx/information'));
  assert.ok(isCheckoutUrl('https://shop.example.com/checkouts/c/abc123def/information'));
  assert.ok(isCheckoutUrl('https://shop.example.com/12345/checkouts/abc123def456'));
  assert.ok(isCheckoutUrl('https://checkout.stripe.com/c/pay/cs_live_abc'));
  assert.ok(isCheckoutUrl('https://store.example/checkout/'));
  assert.ok(isCheckoutUrl('https://store.example/checkout'));
  assert.ok(isCheckoutUrl('https://store.example/en/checkout/shipping'));
  assert.ok(isCheckoutUrl('https://store.example/checkout.php?step=2'));
  assert.ok(isCheckoutUrl('https://store.example/checkout/#payment'));
});

test('checkout URLs: the big stores (sourced patterns)', () => {
  const store = (url) => (R.checkoutSignals(url)[0] || {}).detail;
  assert.equal(store('https://www.amazon.com/gp/buy/spc/handlers/display.html?hasWorkingJavascript=1'), 'Amazon');
  assert.equal(store('https://www.amazon.com/gp/buy/shipoptionselect/handlers/display.html'), 'Amazon');
  assert.equal(store('https://pay.ebay.com/rxo?action=view&sessionid=1'), 'eBay');
  assert.equal(store('https://www.walmart.com/checkout/#/payment'), 'Walmart');
  assert.equal(store('https://www.target.com/co-review'), 'Target');
  assert.equal(store('https://www.bestbuy.com/checkout/r/payment'), 'Best Buy');
  assert.equal(store('https://www.costco.com/CheckoutReviewDisplayView'), 'Costco');
  assert.equal(store('https://www.homedepot.com/mycheckout/checkout'), 'Home Depot');
  assert.equal(store('https://www.wayfair.com/v/checkout/shipping'), 'Wayfair');
  assert.equal(store('https://www.kohls.com/checkout/checkout.jsp'), "Kohl's");
  assert.equal(store('https://www.chewy.com/app/checkout'), 'Chewy');
  assert.equal(store('https://store.example/checkout/order-pay/12/?pay_for_order=true'), 'checkout URL'); // WooCommerce
});

test('checkout URLs seen on real checkouts, caught by the plain /checkout path', () => {
  for (const url of [
    'https://www.etsy.com/checkout/start?cart_id=123',
    'https://www.lowes.com/checkout',
    'https://www.macys.com/my/checkout',
    'https://www.ulta.com/checkout',
    'https://www.sephora.com/checkout/payment',
  ]) assert.ok(isCheckoutUrl(url), url);
});

test('not checkout at the big stores: their carts and confirmations', () => {
  for (const url of [
    'https://www.amazon.com/gp/buy/thankyou/handlers/display.html',
    'https://www.amazon.com/gp/cart/view.html',
    'https://pay.ebay.com/rxo?action=success&sessionid=1',
    'https://cart.payments.ebay.com/sc/view',
    'https://www.walmart.com/cart',
    'https://www.target.com/co-cart',
    'https://www.target.com/co-thankyou',
    'https://www.bestbuy.com/checkout/r/thank-you',
    'https://www.costco.com/CheckoutCartView',
    'https://www.costco.com/OrderConfirmationView',
    'https://www.homedepot.com/mycart/home',
    'https://www.wayfair.com/v/checkout/basket/show',
    'https://www.kohls.com/checkout/shopping_cart.jsp',
    'https://www.apple.com/shop/bag',
  ]) assert.ok(!isCheckoutUrl(url), url);
});

test('not checkout: carts, confirmations, and pages that only mention the word', () => {
  assert.ok(!isCheckoutUrl('https://shop.example.com/checkouts/cn/Z2NwLXVzLWVhc3Qx/thank-you'));
  assert.ok(!isCheckoutUrl('https://shop.example.com/12345/checkouts/abc123def456/thank_you'));
  assert.ok(!isCheckoutUrl('https://store.example/checkout/order-received/1042/?key=wc_order_x'));
  assert.ok(!isCheckoutUrl('https://store.example/checkout/onepage/success/'));
  assert.ok(!isCheckoutUrl('https://store.example/checkout/success'));
  assert.ok(!isCheckoutUrl('https://store.example/checkout/order-confirmation'));
  assert.ok(!isCheckoutUrl('https://store.example/checkout/cart/'));
  assert.ok(!isCheckoutUrl('https://store.example/cart'));
  assert.ok(!isCheckoutUrl('https://blog.example/checkout-tips'));
  assert.ok(!isCheckoutUrl('https://store.example/products/checkout-stand'));
  assert.ok(!isCheckoutUrl('https://example.com/'));
  assert.ok(!isCheckoutUrl('chrome://extensions'));
});

test('cart pages', () => {
  assert.ok(R.isCartPage('https://store.example/cart'));
  assert.ok(R.isCartPage('https://store.example/checkout/cart/'));
  assert.ok(R.isCartPage('https://www.amazon.com/gp/cart/view.html?ref_=nav_cart'));
  assert.ok(R.isCartPage('https://www.costco.com/CheckoutCartDisplayView'));
  assert.ok(R.isCartPage('https://www.macys.com/my-bag'));
  assert.ok(!R.isCartPage('https://store.example/products/cartwheel-toy'));
});

test('card fields: autocomplete hints, common names and placeholders; never a value', () => {
  assert.ok(R.isCardField({ autocomplete: 'cc-number' }));
  assert.ok(R.isCardField({ autocomplete: 'section-pay billing cc-csc' }));
  assert.ok(R.isCardField({ name: 'card_number' }));
  assert.ok(R.isCardField({ name: 'payment[cc_num]' }));
  assert.ok(R.isCardField({ id: 'cardNumber' }));
  assert.ok(R.isCardField({ id: 'creditCardNumber' }));
  assert.ok(R.isCardField({ placeholder: '1234 1234 1234 1234' }));
  assert.ok(R.isCardField({ label: 'Card number' }));
  assert.ok(!R.isCardField({ name: 'discount_code' }));
  assert.ok(!R.isCardField({ name: 'gift_card_pin' }));
  assert.ok(!R.isCardField({ name: 'scorecard-num' }));
  assert.ok(!R.isCardField({ autocomplete: 'email' }));
  assert.ok(!R.isCardField({}));
});

test('payment providers\' card frames', () => {
  assert.equal(R.paymentFrame('https://js.stripe.com/v3/elements-inner-card-8a43.html#x'), 'Stripe');
  assert.equal(R.paymentFrame('https://js.stripe.com/v3/elements-inner-payment-1b2c.html'), 'Stripe');
  assert.equal(R.paymentFrame('https://checkout.pci.shopifycs.com/number-ltr.html?id=x'), 'Shopify');
  assert.equal(R.paymentFrame('https://assets.braintreegateway.com/web/3.97.2/html/hosted-fields-frame.min.html'), 'Braintree');
  assert.equal(R.paymentFrame('https://js.stripe.com/v3/controller-7d5f.html'), null);
  assert.equal(R.paymentFrame('https://www.youtube.com/embed/x'), null);
  assert.equal(R.paymentFrame(''), null);
});

test('siteKey groups a store\'s subdomains', () => {
  assert.equal(R.siteKey('https://secure1.store.apple.com/shop/checkout'), 'apple.com');
  assert.equal(R.siteKey('https://www.amazon.com/gp/buy/spc'), 'amazon.com');
  assert.equal(R.siteKey('https://pay.ebay.com/rxo'), 'ebay.com');
  assert.equal(R.siteKey('https://www.shop.co.uk/checkout'), 'shop.co.uk');
  assert.equal(R.siteKey('https://cool-store.myshopify.com/checkouts/cn/x'), 'cool-store.myshopify.com');
  assert.equal(R.siteKey('http://127.0.0.1:8787/x'), '127.0.0.1:8787');
  assert.equal(R.siteKey('http://localhost:3000/x'), 'localhost:3000');
});

test('checkout ids from the URL', () => {
  assert.equal(R.checkoutId('https://shop.example.com/checkouts/cn/Z2NwLXVzLWVhc3Qx/information'), 'shopify:Z2NwLXVzLWVhc3Qx');
  assert.equal(R.checkoutId('https://www.amazon.com/checkout/p/p-106-1234567-1234567/spc'), 'amazon:p-106-1234567-1234567');
  assert.equal(R.checkoutId('https://store.example/checkout/shipping'), null);
});

test('one checkout plays once: moving between its steps and reloading', () => {
  assert.equal(journey([
    'https://store.example/products/shoes',
    'https://store.example/checkout/shipping',
    'https://store.example/checkout/payment',
    { signal: 'payment_field', url: 'https://store.example/checkout/payment' },
    'https://store.example/checkout/payment',
    'https://store.example/checkout/review',
  ]), 1);
});

test('one checkout plays once: back to the cart and on again', () => {
  assert.equal(journey([
    'https://store.example/checkout/shipping',
    'https://store.example/cart',
    'https://store.example/checkout/shipping',
    'https://store.example/checkout/payment',
  ]), 1);
});

test('one checkout plays once: detours to PayPal or the bank and back', () => {
  assert.equal(journey([
    'https://store.example/checkout/payment',
    'https://www.paypal.com/checkoutnow?token=EC-1',
    'https://store.example/checkout/review',
    'https://acs.bank.example/3ds/challenge',
    'https://store.example/checkout/review',
  ]), 1);
});

test('one checkout plays once: a card field on a page whose URL isn\'t a checkout, then the next step', () => {
  assert.equal(journey([
    'https://store.example/order/details',
    { signal: 'payment_field', url: 'https://store.example/order/details' },
    'https://store.example/order/review',
    { signal: 'payment_field', url: 'https://store.example/order/review' },
  ]), 1);
});

test('checkouts one after another each play', () => {
  assert.equal(journey([
    'https://store.example/checkout/shipping',
    'https://store.example/checkout/payment',
    'https://store.example/checkout/thank-you',
    'https://store.example/products/socks',
    'https://store.example/checkout/shipping',
    'https://store.example/checkout/thank-you',
    'https://store.example/checkout/shipping',
  ]), 3);
});

test('checkouts on different stores each play', () => {
  assert.equal(journey([
    'https://store.example/checkout/shipping',
    'https://other.example/checkout',
  ]), 2);
});

test('a new checkout id is a new checkout', () => {
  assert.equal(journey([
    'https://shop.example.com/checkouts/cn/AAAAAAAA1111/information',
    'https://shop.example.com/checkouts/cn/AAAAAAAA1111/shipping',
    'https://shop.example.com/checkouts/cn/BBBBBBBB2222/information',
  ]), 2);
});

test('pages that aren\'t a checkout never play', () => {
  assert.equal(journey([
    'https://store.example/',
    'https://store.example/products/shoes',
    'https://store.example/cart',
    'https://store.example/checkout/thank-you',
  ]), 0);
});

test('one checkout plays once: back a step the URL doesn\'t give away, and on to payment again', () => {
  assert.equal(journey([
    'https://store.example/buy/shipping',
    'https://store.example/buy/payment',
    { signal: 'payment_field', url: 'https://store.example/buy/payment' },
    'https://store.example/buy/shipping',
    'https://store.example/buy/payment?step=2',
    { signal: 'payment_field', url: 'https://store.example/buy/payment?step=2' },
  ]), 1);
});

test('after an order confirmation, the same payment page is a new checkout', () => {
  assert.equal(journey([
    'https://store.example/buy/payment',
    { signal: 'payment_field', url: 'https://store.example/buy/payment' },
    'https://store.example/buy/thank-you',
    'https://store.example/products/socks',
    'https://store.example/buy/payment',
    { signal: 'payment_field', url: 'https://store.example/buy/payment' },
  ]), 2);
});

test('a checkout page it never reached, after leaving, is a new checkout', () => {
  assert.equal(journey([
    'https://store.example/buy/payment',
    { signal: 'payment_field', url: 'https://store.example/buy/payment' },
    'https://store.example/products/socks',
    'https://store.example/order/review',
    { signal: 'payment_field', url: 'https://store.example/order/review' },
  ]), 2);
});

test('coming back to a checkout\'s page counts only within half an hour', () => {
  const pay = 'https://store.example/buy/payment';
  const t = 1_000_000;
  let state = R.checkoutOnSignal(null, pay, t).state;
  state = R.checkoutOnPage(state, 'https://store.example/products/socks');
  state = R.checkoutOnPage(state, pay);
  assert.equal(R.checkoutOnSignal(state, pay, t + 29 * 60e3).play, false);
  assert.equal(R.checkoutOnSignal(state, pay, t + 31 * 60e3).play, true);
});
