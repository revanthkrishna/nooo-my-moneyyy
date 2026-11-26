/*
 * The hand-to-hand money animation.
 *
 * Self-contained: renders into a closed shadow root so page styles can't touch
 * it, never blocks clicks (pointer-events: none), and removes itself.
 * Exposes globalThis.PurchaseHandsAnimation.play({ amount, currency, host, test }).
 */
(function (root) {
  'use strict';

  const TOTAL_MS = 3600;
  const NOTE_START_MS = 520;
  const NOTE_FLIGHT_MS = 900;
  const NOTE_STAGGER_MS = 150;

  let active = null;

  function formatAmount(amount, currency) {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
    if (currency) {
      try {
        return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
      } catch (e) {
        /* unknown currency code */
      }
    }
    return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // $1–9 → 1 note, $10–99 → 2, $100–999 → 3, $1000+ → 4.
  function noteCount(amount) {
    if (!(amount > 0)) return 1;
    return Math.max(1, Math.min(4, Math.floor(Math.log10(amount)) + 1));
  }

  const CSS = `
    :host { all: initial; }
    .card {
      position: fixed;
      right: 24px;
      bottom: 24px;
      width: 260px;
      box-sizing: border-box;
      padding: 12px 18px 16px;
      border-radius: 22px;
      background: rgba(20, 20, 26, 0.88);
      -webkit-backdrop-filter: blur(14px) saturate(140%);
      backdrop-filter: blur(14px) saturate(140%);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35), inset 0 0 0 1px rgba(255, 255, 255, 0.08);
      color: #fff;
      font: 500 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      pointer-events: none;
      animation:
        card-in 360ms cubic-bezier(.2, .9, .3, 1.2) both,
        card-out 420ms ease-in calc(var(--total) - 440ms) forwards;
    }
    .stage { position: relative; height: 104px; }
    .emoji {
      position: absolute;
      line-height: 1;
      font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
      user-select: none;
    }
    .giver {
      left: 0;
      top: 4px;
      font-size: 56px;
      transform-origin: 20% 30%;
      animation: give 520ms ease-in-out 300ms both;
    }
    .receiver {
      right: 0;
      top: 46px;
      font-size: 56px;
      transform: scaleX(-1);
      animation: catch 420ms ease-out var(--catch-at) both;
    }
    .flight {
      position: absolute;
      left: 44px;
      top: 30px;
      animation: fly-x ${NOTE_FLIGHT_MS}ms cubic-bezier(.45, 0, .55, 1) var(--d) both;
    }
    .arc { display: block; animation: fly-y ${NOTE_FLIGHT_MS}ms linear var(--d) both; }
    .note {
      display: block;
      font-size: 32px;
      animation:
        appear 160ms ease-out var(--d) both,
        tuck 260ms ease-in calc(var(--d) + ${NOTE_FLIGHT_MS}ms) forwards;
    }
    .sparkle {
      right: 10px;
      top: 18px;
      font-size: 18px;
      opacity: 0;
      animation: sparkle 700ms ease-out var(--catch-at) both;
    }
    .caption {
      display: flex;
      align-items: baseline;
      gap: 8px;
      margin-top: 6px;
      animation: rise 360ms ease-out 1150ms both;
    }
    .amount {
      flex: none;
      white-space: nowrap;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.01em;
      font-variant-numeric: tabular-nums;
    }
    .where {
      opacity: 0.72;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      min-width: 0;
    }

    @keyframes card-in {
      from { opacity: 0; transform: translateY(18px) scale(0.94); }
      to { opacity: 1; transform: none; }
    }
    @keyframes card-out {
      to { opacity: 0; transform: translateY(14px) scale(0.97); }
    }
    @keyframes give {
      0% { transform: none; }
      45% { transform: rotate(12deg) translateY(4px); }
      100% { transform: rotate(-4deg); }
    }
    @keyframes catch {
      0% { transform: scaleX(-1) translateY(0); }
      35% { transform: scaleX(-1) translateY(7px) rotate(-6deg); }
      100% { transform: scaleX(-1) translateY(0); }
    }
    @keyframes fly-x {
      from { transform: translateX(0); }
      to { transform: translateX(var(--dx)); }
    }
    @keyframes fly-y {
      0% { transform: translateY(0) rotate(-14deg); animation-timing-function: cubic-bezier(.2, .6, .4, 1); }
      48% { transform: translateY(-32px) rotate(2deg); animation-timing-function: cubic-bezier(.6, 0, .8, .4); }
      100% { transform: translateY(var(--dy)) rotate(16deg); }
    }
    @keyframes appear {
      from { opacity: 0; transform: scale(0.6); }
      to { opacity: 1; transform: none; }
    }
    @keyframes tuck {
      to { opacity: 0; transform: scale(0.55) translateY(6px); }
    }
    @keyframes sparkle {
      0% { opacity: 0; transform: scale(0.4) rotate(-20deg); }
      40% { opacity: 1; transform: scale(1.15) rotate(0deg); }
      100% { opacity: 0; transform: scale(0.9) translateY(-8px); }
    }
    @keyframes rise {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: none; }
    }

    @media (prefers-reduced-motion: reduce) {
      .card { animation: fade-in 200ms both, card-out 300ms ease-in calc(var(--total) - 320ms) forwards; }
      .giver, .receiver, .sparkle, .caption { animation: none; }
      .flight { display: none; }
      @keyframes fade-in { from { opacity: 0; } }
    }
  `;

  function play(opts) {
    opts = opts || {};
    const doc = root.document;
    if (!doc || !doc.documentElement) return;
    if (active) active.remove();

    const amountText = formatAmount(opts.amount, opts.currency);
    const notes = noteCount(opts.amount);
    const catchAt = NOTE_START_MS + NOTE_FLIGHT_MS + (notes - 1) * NOTE_STAGGER_MS;
    const total = Math.max(TOTAL_MS, catchAt + 1900);

    const host = doc.createElement('purchase-hands-overlay');
    host.style.cssText = 'all: initial; position: fixed; z-index: 2147483647; pointer-events: none;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const style = doc.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const card = doc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    card.style.setProperty('--total', total + 'ms');
    card.style.setProperty('--catch-at', catchAt + 'ms');

    const stage = doc.createElement('div');
    stage.className = 'stage';
    stage.setAttribute('aria-hidden', 'true');

    const giver = doc.createElement('span');
    giver.className = 'emoji giver';
    giver.textContent = '\u{1FAF3}'; // 🫳 palm down hand
    stage.appendChild(giver);

    for (let i = 0; i < notes; i++) {
      const flight = doc.createElement('span');
      flight.className = 'flight';
      flight.style.setProperty('--d', NOTE_START_MS + i * NOTE_STAGGER_MS + 'ms');
      // Later notes land slightly further along / higher, like a small stack.
      flight.style.setProperty('--dx', 128 - i * 5 + 'px');
      flight.style.setProperty('--dy', 12 - i * 3 + 'px');
      const arc = doc.createElement('span');
      arc.className = 'arc';
      const note = doc.createElement('span');
      note.className = 'emoji note';
      note.style.position = 'static';
      note.textContent = '\u{1F4B5}'; // 💵 banknote
      arc.appendChild(note);
      flight.appendChild(arc);
      stage.appendChild(flight);
    }

    const receiver = doc.createElement('span');
    receiver.className = 'emoji receiver';
    receiver.textContent = '\u{1FAF4}'; // 🫴 palm up hand
    stage.appendChild(receiver);

    const sparkle = doc.createElement('span');
    sparkle.className = 'emoji sparkle';
    sparkle.textContent = '✨'; // ✨
    stage.appendChild(sparkle);

    const caption = doc.createElement('div');
    caption.className = 'caption';
    const amountEl = doc.createElement('span');
    amountEl.className = 'amount';
    const whereEl = doc.createElement('span');
    whereEl.className = 'where';
    const site = opts.host ? String(opts.host) : '';

    if (opts.test && !amountText) {
      amountEl.textContent = 'Test run';
      whereEl.textContent = site ? 'on ' + site : '';
    } else if (amountText) {
      amountEl.textContent = '−' + amountText; // "−$42.99"
      whereEl.textContent = site ? 'at ' + site : 'spent';
    } else {
      amountEl.textContent = 'Purchase!';
      whereEl.textContent = site ? 'at ' + site : '';
    }
    caption.append(amountEl, whereEl);

    card.append(stage, caption);
    shadow.appendChild(card);
    doc.documentElement.appendChild(host);
    active = host;

    setTimeout(() => {
      host.remove();
      if (active === host) active = null;
    }, total);
  }

  root.PurchaseHandsAnimation = { play, formatAmount, noteCount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
