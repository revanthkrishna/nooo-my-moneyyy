# nooo... my moneyyy

A Chrome extension that plays a short animation whenever you make a purchase online.

A frosted-glass Reuleaux triangle (smoky, translucent, blurring the page behind it) slides in diagonally from the top-right corner, one rounded corner pointing down and a little to the right, its top and right running just off the page. Seen as if you were standing at a counter: the other person's open hand comes down from the top and waits; your hand comes straight up holding three notes upright at their bottom centre (thumb on the front, fingers curled behind) and brings them into it; their hand closes on the top, finger by finger with the timing tracked from a real hand-off on video; you lift your thumb and draw your hand away, your fingers relaxing open as it goes; they lift away with the notes; the triangle slides back out to the corner, all in about 1.6 seconds. The hands are emoji-yellow cartoon hands built in code (`design/hand3d/cartoon.js`): smooth, even fingers with joints that only bend the way a real hand's do, soft light, and warm orange in the creases and towards the edges.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder.
3. Pin **nooo... my moneyyy** in the toolbar, open any normal web page, and click **Play test animation** in its popup.

The popup is a testing panel. It has a test button and a list of recent detections showing which clues matched. **Clear** also forgets which orders already played, so test pages can play again.

To try detection without buying anything, serve the test pages and open the index:

```bash
npm run serve
```

Then visit <http://127.0.0.1:8787/test/pages/>. Each page says whether it should play the animation. The server tells the browser not to cache, so a normal reload always shows your latest changes.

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
| `src/animation.js` | Plays the pre-rendered frames on a canvas in a closed shadow root. Never blocks clicks; with reduced motion it shows one still |
| `src/anim/` | The rendered animation: `frames/000.webp` … (24 fps, 640 px) and `anim.json`. Generated, don't edit by hand |
| `design/hand3d/` | The animation's source: a 3D scene rendered in ink style. `rig.js` (posable hand), `anim.js` (poses, layout, timing, collision check), `ink.js` (outline + inner lines), `anim.html` (scrub it) |
| `assets/hands/` | The 3D hand model (WebXR generic hand, MIT licence) |
| `scripts/render-frames.mjs` | Renders `design/hand3d/anim.html` into `src/anim/` with your local Chrome (`npm run render`) |
| `src/popup.*` | Testing panel: test button and recent detections |
| `test/` | Node unit tests (`npm test`) and test pages |

## Development

```bash
npm test
```

After editing, click the reload icon on the extension's card in `chrome://extensions`, then reload the page you're testing. To see the extension's decisions, open the service worker console from that card. It logs each signal, and whether it decided on a purchase, with a `[purchase-hands]` prefix.

### Working on the animation

The animation is a small 3D scene (two right hands, three notes, a 45° camera) drawn as white fills with black ink lines. The extension doesn't run 3D: it plays frames rendered ahead of time, which keeps it light on every site.

1. Start the test server (`npm run serve`) and open <http://127.0.0.1:8787/design/hand3d/anim.html>. Scrub with the slider, or add `?strip=300,900,1450` for a row of stills.
2. Change poses, timing or layout in `design/hand3d/anim.js`. In the page's console, `A.anim.overlaps(t)` lists any part of a hand that sinks into the notes at time `t` (it should always be empty).
3. Run `npm run render` to write new frames to `src/anim/`, then reload the extension.

<http://127.0.0.1:8787/test/pages/animation-preview.html> plays the overlay exactly as the extension does. The older pose experiments are in `design/hand3d.html`.

### Animation skills

`.claude/skills/` holds the animation skills used to build this, so Claude sessions in this repo load them automatically:

- From [greensock/gsap-skills](https://github.com/greensock/gsap-skills) (MIT): `gsap-core`, `gsap-timeline`, `gsap-plugins`, `gsap-performance` (used for the earlier 2D version).
- From [dylantarre/animation-principles](https://github.com/dylantarre/animation-principles) (MIT): `animator-traditional`, `anticipation-payoff`, `naturalistic-motion`.
