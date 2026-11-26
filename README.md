# purchase-hands

A Chrome extension that plays a little animation of one hand handing money to another whenever you make a purchase online. 🫳💵🫴

## Try it

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder.
3. Pin **Purchase Hands** in the toolbar, open any normal web page, and click **Play test animation** in its popup.

To try detection without buying anything, serve the test pages and open the index:

```bash
npm run serve
```

Then visit <http://127.0.0.1:8787/test/pages/>. Each page says whether it should play the animation.

## How purchase detection works

Chrome has no built-in "purchase" event, so the extension collects clues and only plays when it's confident.

| Signal | Weight | Where it comes from |
| --- | --- | --- |
| Analytics purchase event | 0.9 | GA4 `purchase`, Meta Pixel `Purchase`, TikTok `CompletePayment`, Pinterest `checkout`. Seen either in the page's `dataLayer` or in the outgoing analytics request |
| Shopify checkout | 0.9 | `window.Shopify.checkout` on the thank-you page |
| Store platform URL | 0.8 | Shopify, WooCommerce, Amazon, Magento, BigCommerce confirmation URLs |
| Confirmation text | 0.5 | "Thank you for your order", "Order confirmed", … |
| URL keyword | 0.35 | `/thank-you`, `/order-confirmation`, `/checkout/success`, … |
| Order number | 0.3 | "Order #10482", "Confirmation no. AB-778" |

Weights combine as `1 − Π(1 − weight)`, and the threshold is **0.75**. Any one strong signal is enough. The generic clues only count when the URL keyword, confirmation text and order number all appear together. Each order plays once, matched by order ID and by page URL, so reloading a confirmation page won't replay it.

All detection runs locally. Nothing is sent anywhere, and requests are only observed, never blocked or changed.

### Known gaps

- Ad blockers that block analytics, and stores that send analytics from their own servers, remove the strongest signal. The URL and text clues still work.
- Purchases in native apps, Apple Pay sheets, or outside Chrome can't be seen.
- `🫳` and `🫴` need a recent emoji font. They look right on macOS and current Windows/Android.

## Code map

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3. Permissions: `storage`, `webRequest`, all sites |
| `src/rules.js` | Pure detection rules and scoring, shared by the worker, the content script and the tests |
| `src/background.js` | Service worker. Collects signals per tab, decides, removes duplicates, keeps history |
| `src/page-hook.js` | Runs in the page's own JS world. Watches `dataLayer` and `Shopify.checkout` |
| `src/content.js` | Relays page-hook signals, scans page text, plays the animation |
| `src/animation.js` | The overlay: a Shadow DOM card that never blocks clicks and respects reduced motion |
| `src/popup.*` | On/off switch, mute per site, test button, recent detections |
| `test/` | Node unit tests (`npm test`) and test pages |

## Development

```bash
npm test
```

After editing, click the reload icon on the extension's card in `chrome://extensions`, then reload the page you're testing. To see the extension's decisions, open the service worker console from that card. It logs each signal and its score with a `[purchase-hands]` prefix.
