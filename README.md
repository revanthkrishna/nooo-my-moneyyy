# purchase-hands

A Chrome extension that plays a short animation whenever you make a purchase online. A hand holding bills slides in from the right edge of the screen, a second hand reaches down from the top and takes them, and both pull back out of view. The number of bills grows with the amount: 1 bill under $10, up to 4 bills at $1,000 or more.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder.
3. Pin **Purchase Hands** in the toolbar, open any normal web page, and click **Play test animation** in its popup.

The popup is a testing panel. It has a test button and a list of recent detections showing which clues matched. **Clear** also forgets which orders already played, so test pages can play again.

To try detection without buying anything, serve the test pages and open the index:

```bash
npm run serve
```

Then visit <http://127.0.0.1:8787/test/pages/>. Each page says whether it should play the animation.

## How purchase detection works

Chrome has no built-in "purchase" event, so the extension looks for clues. The rule is simple: **any one strong clue, or all three weak clues together.**

**Strong clues** only appear on real order confirmations:

- **Analytics purchase event:** GA4 `purchase`, Meta Pixel `Purchase`, TikTok `CompletePayment`, Pinterest `checkout`. Seen in the page's `dataLayer` or in the outgoing analytics request.
- **Shopify checkout:** `window.Shopify.checkout` on the thank-you page.
- **Store platform URL:** Shopify, WooCommerce, Amazon, Magento or BigCommerce order-confirmation URLs.

**Weak clues** each also appear on pages that aren't purchases, so one alone isn't enough:

- **URL keyword:** `/thank-you`, `/order-confirmation`, `/checkout/success`, … (also newsletter sign-up pages)
- **Confirmation text:** "Thank you for your order", "Order confirmed", … (also help articles and emails)
- **Order number:** "Order #10482", "Confirmation no. AB-778" (also order-history pages)

Each order plays once, matched by order ID and page URL, so reloading a confirmation page won't replay it.

All detection runs locally. Nothing is sent anywhere, and requests are only observed, never blocked or changed.

### Known gaps

- Ad blockers that block analytics, and stores that send analytics from their own servers, remove the strongest signal. The URL and text clues still work.
- Purchases in native apps, Apple Pay sheets, or outside Chrome can't be seen.

## Code map

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3. Permissions: `storage`, `webRequest`, all sites |
| `src/rules.js` | Pure detection rules and the strong/weak decision, shared by the worker, the content script and the tests |
| `src/background.js` | Service worker. Collects signals per tab, decides, removes duplicates, keeps history |
| `src/page-hook.js` | Runs in the page's own JS world. Watches `dataLayer` and `Shopify.checkout` |
| `src/content.js` | Relays page-hook signals, scans page text, plays the animation |
| `src/animation.js` | The vector hands animation, top-right corner. Shadow DOM, never blocks clicks, respects reduced motion |
| `src/popup.*` | Testing panel: test button and recent detections |
| `test/` | Node unit tests (`npm test`) and test pages |

## Development

```bash
npm test
```

After editing, click the reload icon on the extension's card in `chrome://extensions`, then reload the page you're testing. To see the extension's decisions, open the service worker console from that card. It logs each signal, and whether it decided on a purchase, with a `[purchase-hands]` prefix.

To work on the animation, open `test/pages/animation-preview.html` from the test server. Its scrubber pauses the animation at any moment.
