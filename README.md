# purchase-hands

A Chrome extension that plays a short animation whenever you make a purchase online.

A mint circle peeks in from the top-right corner of the page. Inside it, a hand reaches in from the left and opens to receive. Two hands come in from the right: one holds a wallet, the other pinches notes out of it one at a time, carries them over and hands them off. Then everyone leaves and the circle shrinks away, all in under 3 seconds. The number of notes grows with the amount: 1 note under $10, up to 4 at $1,000 or more.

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
| `src/animation.js` | The animation: one GSAP timeline tweening the scene's numbers, redrawn every frame. Shadow DOM, never blocks clicks, respects reduced motion |
| `src/art/rig.js` | Procedural ink-style hands: each hand is drawn from a few numbers (finger curl, spread, thumb angle), so every in-between frame is a real hand |
| `src/art/poses.js` | The key poses (taker relaxed/open/grasp, top hand ready/pinch/release, wallet hand) |
| `src/art/scene.js` | Lays out the circle, hands, wallet and notes; shared by the extension and the storyboard |
| `src/vendor/gsap.min.js` | GSAP 3.15 (free under GreenSock's standard licence), copied from `node_modules` with `npm run vendor` |
| `design/` | Storyboard source: `frames.js` (the 10 key states), `storyboard.html` and `poses.html` previews, `build-storyboard.js` exports SVGs |
| `src/popup.*` | Testing panel: test button and recent detections |
| `test/` | Node unit tests (`npm test`) and test pages |

## Development

```bash
npm test
```

After editing, click the reload icon on the extension's card in `chrome://extensions`, then reload the page you're testing. To see the extension's decisions, open the service worker console from that card. It logs each signal, and whether it decided on a purchase, with a `[purchase-hands]` prefix.

To work on the animation, open <http://127.0.0.1:8787/test/pages/animation-preview.html> from the test server. It has a speed control and a scrubber that pauses at any moment.

### Design

The storyboard for review lives on a Claude design canvas (one frame per state, plus the key hand poses). Its source is in `design/`:

- <http://127.0.0.1:8787/design/storyboard.html> previews all frames (`?f=5,6&big=1` for a closer look).
- <http://127.0.0.1:8787/design/poses.html> shows the key hand poses.
- `node design/build-storyboard.js` exports the frames as SVG into `design/out/`.

Change a pose in `src/art/poses.js` and both the storyboard and the extension pick it up.

### Animation skills

`.claude/skills/` holds the animation skills used to build this, so Claude sessions in this repo load them automatically:

- From [greensock/gsap-skills](https://github.com/greensock/gsap-skills) (MIT): `gsap-core`, `gsap-timeline`, `gsap-plugins`, `gsap-performance`.
- From [dylantarre/animation-principles](https://github.com/dylantarre/animation-principles) (MIT): `animator-traditional`, `anticipation-payoff`, `naturalistic-motion`.
