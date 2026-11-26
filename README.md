# purchase-hands

A Chrome extension that plays a little animation of one hand handing money to another whenever you make a purchase online.

## How purchase detection works (planned)

Chrome has no built-in "purchase" event, so the extension infers one from several signals and only animates when it's confident:

1. **Analytics purchase events** – GA4 `purchase`, Meta Pixel `Purchase`, and similar conversion hits that most stores send on their order-confirmation page.
2. **Known checkout platforms** – confirmation URLs for Shopify, WooCommerce, Amazon, Stripe Checkout, etc.
3. **Page heuristics** – "Thank you for your order", order numbers, confirmation-style URLs.

All detection runs locally in the browser; nothing is sent anywhere.

## Development

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
