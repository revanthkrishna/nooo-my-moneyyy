# nooo... my moneyyy

A Chrome extension that asks you to hand over the money when you're about to pay online: as you reach a store's checkout, once per checkout. You give it by dragging your hand up.

A frosted-glass rectangle (smoky, translucent, blurring the page behind it) slides and fades in diagonally from the top-right corner and stays peeking in: its top and right edges are off the page, and its bottom-left corner has a squircle's soft curve. Seen as if you were standing at a counter: the other person's open hand comes down from the top and waits, and your hand comes up at the bottom, its wrist and a little sleeve showing, holding three notes upright at their bottom centre (thumb on the front, fingers curled behind). Their hand asks for it with a "gimme" curl of all four fingers, once as it arrives and then every 3 seconds until you give. The first time you ever see it, a "drag / to / give" hint (Mulish, the sans serif from the portfolio site) appears right of the notes after 3 seconds: it fades in, holds still for a second, moves up, stops, and quickly fades out, then does it again after a 3-second pause, until you start dragging. Once you've given, it never shows again (see Development for bringing it back).

**You give it by dragging your hand up** to theirs: any upward drag on the glass moves it, and only along its way up (sideways and downward movement do nothing). Let go past about a third of the way and it goes the rest of the way; let go earlier and it drops back to wait. With the keyboard, Tab to it and press Enter or Space. Then their hand closes on the top, finger by finger with the timing tracked from a real hand-off on video; you lift your thumb and draw your hand away, your fingers relaxing open as it goes; they lift away with the notes; the glass slides and fades back out to the corner. Only the glass takes the pointer: the rest of the page stays clickable.

The hands are emoji-style 3D hands (`design/hand3d/hand.js`): one sculpted hand on a real hand's joints, its fingers a little longer than sculpted and its thumb built from the bones, muscles and skin at its base, with soft studio light and warm orange where fingers meet and in the shade.

## Try it

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder.
3. To see the animation without a checkout, open the animation preview below and click **Play**.

When it's installed, it opens a welcome page in a new tab (`src/welcome.html`): the logo, the name, one line on what happens next. It opens only on a fresh install, not on updates or reloads. Later this page becomes the settings page (skin colour). There is no popup: clicking the toolbar icon does nothing, and the extension has no settings yet.

To try detection without buying anything, serve the test pages and open the index:

```bash
npm run serve
```

Then visit <http://127.0.0.1:8787/test/pages/>. Each page says whether it should play the animation. The server tells the browser not to cache, so a normal reload always shows your latest changes.

## When it plays

Chrome has no built-in "about to pay" event, so the extension looks for clues. **It plays once per checkout, as the checkout starts.** Any one of these starts a checkout:

- **A checkout page.** The URL is a checkout step of a big store (see below), of a store platform (Shopify, Stripe Checkout), or any site's plain `/checkout` page (WooCommerce, BigCommerce, Magento and most custom stores). Carts and order confirmations don't count.
- **A card number field on screen.** An input marked as a card number (`autocomplete="cc-number"`, or a name like `card_number`), or a payment provider's card frame (Stripe, Shopify, Braintree, Adyen, PayPal, CyberSource, Checkout.com). Only the field's attributes are checked, never what's typed in it.
- **The payment sheet opening.** The page calls the browser's payment sheet (Google Pay, Apple Pay), for example an express "Buy with Google Pay" button on a product page.

**Once per checkout.** Moving between shipping, payment and review, reloading, going back to the cart, or a detour to PayPal or the bank's card check is all the same checkout: it doesn't play again. Leaving the checkout for an ordinary page of the store (the order confirmation, a product, the home page) ends it, so the next checkout plays again, and so does every checkout on another store. Coming back to a page of the same checkout within 30 minutes, without having reached an order confirmation, picks it up again without playing; that covers stores whose step URLs don't look like a checkout, where stepping back a step would otherwise look like leaving. A new Shopify or Amazon checkout id is a new checkout too. Each tab keeps its own checkout in progress.

**When you can see it.** It waits until the page has content, and if the checkout opened in a background tab, until you switch to that tab. It then waits for you to drag your hand up, for as long as the page is open. With reduced motion it fades in, doesn't beckon (the hint just shows, without moving), and shows a still of the hand-off once you give.

All detection runs locally. Nothing is sent anywhere, and nothing on the page is changed.

### Checkout pages

The big stores' checkout URLs aren't documented, so only patterns with a source are listed (`STORE_CHECKOUTS` in `src/rules.js`). Stores not listed are still caught by a plain `/checkout` path or by their card field, but a store with your card saved and no `/checkout` in its URL can be missed.

| Store | Checkout | Not checkout (cart, confirmation) | Source |
| --- | --- | --- | --- |
| Amazon | `/gp/buy/…`, `/checkout/p/…` | `/gp/cart/…`, `/gp/buy/thankyou/…` | Chromium's shopping heuristics |
| eBay | `pay.ebay.com/rxo`, `/rgxo` | `?action=success` | Chromium's shopping heuristics |
| Walmart | `/checkout…` | `/cart` | open-source checkout bots |
| Target | `/co-…` | `/co-cart`, `/co-thankyou` | robots.txt, checkout bots |
| Best Buy | `/checkout/r/…` | `/checkout/r/thank-you` | checkout bots |
| Costco | `CheckoutReviewDisplayView`, `BillingPaymentDisplayView`, … | `CheckoutCartView`, `OrderConfirmationView` | robots.txt |
| Home Depot | `/checkout…`, `/mycheckout…` | `/mycart/…` | robots.txt |
| Wayfair | `/v/checkout/…` | `/v/checkout/basket/…` | robots.txt |
| Kohl's | `/checkout/…` | `/checkout/shopping_cart.jsp` | robots.txt |
| Chewy | `/app/checkout…` | | robots.txt |
| Shopify | `/checkouts/…` (`c/`, `cn/`, `co/`, or after the shop id) | `…/thank-you`, `…/thank_you` | Shopify community |
| Etsy | `/checkout/start…` | | a real checkout (plain `/checkout` path) |
| Lowe's | `/checkout` | | a real checkout (plain `/checkout` path) |
| Macy's | `/my/checkout` | `/my-bag` | a real checkout (plain `/checkout` path) |
| Ulta | `/checkout` | | a real checkout (plain `/checkout` path) |
| Sephora | `/checkout/…` (e.g. `/checkout/payment`) | | a real checkout (plain `/checkout` path) |

Not found (caught only by a plain `/checkout` path or a card field): Temu, Shein, Newegg.

### After the purchase (switched off)

The extension used to play on order confirmations instead. That code is still there, switched off in `TRIGGERS` in `src/rules.js` (to switch it back on, also add the `webRequest` permission back to `manifest.json`: it's left out while unused): any one strong clue (an analytics `purchase` event, Shopify's thank-you page, a store platform's confirmation URL) or all three weak ones (a "thank-you" URL, confirmation text, an order number).

### Known gaps

- Checkouts with your card already saved show no card field, so on stores not in the table above with no `/checkout` in the URL, it can miss them.
- Purchases in native apps, or outside Chrome, can't be seen.

## Code map

| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3. Permissions: `storage`, all sites. No popup |
| `src/rules.js` | Pure detection rules: checkout pages, card fields, once per checkout (and the switched-off after-purchase rules), shared by the worker, the content script and the tests |
| `src/background.js` | Service worker. Opens the welcome page on install, keeps each tab's checkout in progress and decides when to play |
| `src/welcome.html`, `src/welcome.css` | The welcome page, opened once on install. No script |
| `src/page-hook.js` | Runs in the page's own JS world. Notices the payment sheet opening (and, after-purchase only, `dataLayer` and `Shopify.checkout`) |
| `src/content.js` | Watches for card fields, relays page-hook signals, plays the animation once the page is showing |
| `src/animation.js` | Plays the pre-rendered frames on a canvas in a closed shadow root: arrive, beckon every few seconds, follow your drag, then the hand-off. Only the glass takes the pointer; with reduced motion it fades and shows stills |
| `src/anim/` | The rendered animation: `frames/000.webp` … (24 fps, 768 px) and `anim.json`, in parts (arrive, beckon, drag, give). Generated, don't edit by hand |
| `design/hand3d/` | The animation's source, a 3D scene: `hand.js` (the hand: bends and draws any pose), from `hand-mesh.js` (its sculpted shape, made by `bake-hand.mjs`), `hand-rig.js` (a real hand's joints, made by `bake-rig.mjs` from the public-domain Godot XR Tools hand by Miodrag Sejic), `thumb.js` (the thumb's anatomy, its sizes fitted by `fit-thumb.mjs`) and `surface.js` (turns that into skin); `cartoon.js` (adds the sleeve, skin tones and grips), `studio.js` (light and colour), `anim.js` (poses, layout, timing, collision check), `anim.html` (scrub it), `poses.html` (the hand in 16 poses) |
| `assets/hands/` | The 3D hand model (WebXR generic hand, MIT licence) |
| `scripts/render-frames.mjs` | Renders `design/hand3d/anim.html` into `src/anim/` with your local Chrome (`npm run render`) |
| `design/logo/` | The logo: `money-wings.png` inside a rounded Reuleaux triangle (`design/triangle.js`, the popup's first background) on a solid deep slate. Open `logo.html` to see it at every size |
| `assets/fonts/` | Mulish, with its SIL Open Font License: the hint's Bold cut down to the letters of "drag to give" (1.4 KB), and the full Latin variable font for the welcome page (30 KB) |
| `assets/icons/` | The extension's icons (16, 32, 48, 128 px, plus a 512 px copy). Generated by `npm run logo`, don't edit by hand |
| `test/` | Node unit tests (`npm test`) and test pages |
| `scripts/package.mjs` | Builds the store upload, `dist/nooo-my-moneyyy-<version>.zip`, from an allow-list (`npm run package`) |
| `store/` | Store listing images and the privacy policy |

## Development

```bash
npm test
```

After editing, click the reload icon on the extension's card in `chrome://extensions`, then reload the page you're testing. To see the extension's decisions, open the service worker console from that card. It logs each signal, and whether it started a new checkout, with a `[purchase-hands]` prefix.

Reloading the extension also forgets the checkouts in progress, so test pages play again. To see the "drag to give" hint again after you've given once, run this in the service worker console:

```js
chrome.storage.local.remove('hintLearnt')
```

### Publishing

`npm run package` writes `dist/nooo-my-moneyyy-<version>.zip` for the Chrome Web Store. Only the files listed in `scripts/package.mjs` go in; it stops if the manifest, the welcome page or the animation refers to a file that isn't on that list. Bump `version` in `manifest.json` (and `package.json`) before each upload.

### Working on the animation

The animation is a small 3D scene (two right hands, three notes, a 45° camera) drawn as white fills with black ink lines. The extension doesn't run 3D: it plays frames rendered ahead of time, which keeps it light on every site.

1. Start the test server (`npm run serve`) and open <http://127.0.0.1:8787/design/hand3d/anim.html>. Scrub the hand-off with the slider, or add `?strip=300,900,1450` for a row of stills. The waiting part has its own states in the strip: `t0.3` arriving at 0.3 s, `g0.5` your hand dragged halfway up, `b0.25` a quarter into a gimme (e.g. `?strip=t0.3,g0,b0.25,g1`).
2. Change poses, timing or layout in `design/hand3d/anim.js`. In the page's console, `A.anim.overlaps(t)` lists any part of a hand that sinks into the notes at time `t` (it should always be empty).
3. Run `npm run render` to write new frames to `src/anim/`, then reload the extension.

<http://127.0.0.1:8787/test/pages/animation-preview.html> plays the overlay exactly as the extension does. The older pose experiments are in `design/hand3d.html`.

### Animation skills

`.claude/skills/` holds the animation skills used to build this, so Claude sessions in this repo load them automatically:

- From [greensock/gsap-skills](https://github.com/greensock/gsap-skills) (MIT): `gsap-core`, `gsap-timeline`, `gsap-plugins`, `gsap-performance` (used for the earlier 2D version).
- From [dylantarre/animation-principles](https://github.com/dylantarre/animation-principles) (MIT): `animator-traditional`, `anticipation-payoff`, `naturalistic-motion`.
