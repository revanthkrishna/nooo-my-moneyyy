/*
 * Purchase Hands scene: lays the hands, wallet and notes out inside the mint
 * circle that peeks in from the top-right corner of the screen.
 *
 * scene(state) → SVG markup for a W × H crop of the screen's top-right corner.
 * The storyboard renders its frames with it; the extension animates the same
 * state values with GSAP.
 */
(function (root) {
  'use strict';

  const R = root.PurchaseHandsRig || (typeof require === 'function' ? require('./rig.js') : null);
  const POSES = root.PurchaseHandsPoses || (typeof require === 'function' ? require('./poses.js') : null);

  const W = 600;
  const H = 420;
  const CIRCLE = { x: 412, y: 126, r: 212 }; // cut by the top and right edges
  const S = 1.5; // hand scale

  // Final ("arrived") positions.
  const TAKER_WRIST = [232, 176];
  const WALLET_WRIST = [578, 254];
  const WALLET_ON_PALM = [44, 0]; // local, before scale
  const NOTE_ON_TAKER = [70, -2]; // local: where notes lie in the taker's palm

  const deg = (d) => (d * Math.PI) / 180;
  const f1 = R.f1;

  /** Blend two pose parameter objects (numbers and number arrays). */
  function mix(a, b, t) {
    if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
    if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => mix(v, b[i], t));
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const out = {};
      for (const k of Object.keys(Object.assign({}, a, b))) out[k] = k in a && k in b ? mix(a[k], b[k], t) : k in b ? b[k] : a[k];
      return out;
    }
    return t < 0.5 ? a : b;
  }

  /** A pose by name ("taker.open") or a mix: { from, to, t }. */
  function pose(p) {
    if (typeof p === 'string') {
      const [who, name] = p.split('.');
      return POSES[who][name];
    }
    if (p && p.from) return mix(pose(p.from), pose(p.to), p.t);
    return p;
  }

  function wristForPinch(target, angle, poseParams) {
    // The giver is mirrored (points left). Find the wrist that puts the
    // pinch point (index tip / thumb tip midpoint) on `target`.
    const h = R.hand(poseParams);
    const lp = [(h.tips[0][0] + h.thumbTip[0]) / 2, (h.tips[0][1] + h.thumbTip[1]) / 2];
    const v = [-lp[0] * S, lp[1] * S];
    const a = deg(angle);
    const rv = [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
    return [target[0] - rv[0], target[1] - rv[1]];
  }

  const rot2 = (v, angle) => {
    const a = deg(angle);
    return [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  };

  /** Where notes rest in the taker's palm, in screen coordinates. */
  function takerNotesSpot(t) {
    t = t || {};
    const tw = [TAKER_WRIST[0] + (t.dx || 0), TAKER_WRIST[1] + (t.dy || 0)];
    const v = rot2([NOTE_ON_TAKER[0] * S, NOTE_ON_TAKER[1] * S], t.rot || 0);
    return { x: tw[0] + v[0], y: tw[1] + v[1], rot: 84 + (t.rot || 0) };
  }

  /** Where notes hang from the giver's pinch, in screen coordinates. */
  function giverNotesSpot(gv) {
    const gp = pose(gv.pose || 'giver.pinch');
    const h0 = R.hand(gp);
    const pp = [(h0.tips[0][0] + h0.thumbTip[0]) / 2, (h0.tips[0][1] + h0.thumbTip[1]) / 2];
    const nr = gv.noteRot == null ? 90 : gv.noteRot;
    const na = deg(nr);
    const local = [pp[0] + Math.cos(na) * 22, pp[1] + Math.sin(na) * 22];
    const wr = wristForPinch(gv.at, gv.angle || 0, gp);
    const v = rot2([-local[0] * S, local[1] * S], gv.angle || 0);
    return { x: wr[0] + v[0], y: wr[1] + v[1], rot: 180 - nr + (gv.angle || 0) };
  }

  /** Free notes (screen coordinates) placed inside a hand's local group. */
  function notesIn(n, inverse) {
    if (!n || !n.count) return '';
    return R.group(
      inverse,
      R.group(`translate(${f1(n.x)} ${f1(n.y)}) rotate(${f1(n.rot || 0)}) scale(${f1((n.scale || 0.92) * S)})`, R.noteStack(n.count, n.spread == null ? 0.8 : n.spread))
    );
  }

  function arrow(x1, y1, x2, y2) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const h1 = [x2 - 9 * Math.cos(a - 0.45), y2 - 9 * Math.sin(a - 0.45)];
    const h2 = [x2 - 9 * Math.cos(a + 0.45), y2 - 9 * Math.sin(a + 0.45)];
    return (
      `<path d="M ${f1(x1)} ${f1(y1)} L ${f1(x2)} ${f1(y2)}" fill="none" stroke="#2F6BFF" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>` +
      `<path d="M ${f1(h1[0])} ${f1(h1[1])} L ${f1(x2)} ${f1(y2)} L ${f1(h2[0])} ${f1(h2[1])}" fill="none" stroke="#2F6BFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  }

  function arcArrow(x1, y1, cx, cy, x2, y2) {
    const a = Math.atan2(y2 - cy, x2 - cx);
    const h1 = [x2 - 9 * Math.cos(a - 0.45), y2 - 9 * Math.sin(a - 0.45)];
    const h2 = [x2 - 9 * Math.cos(a + 0.45), y2 - 9 * Math.sin(a + 0.45)];
    return (
      `<path d="M ${f1(x1)} ${f1(y1)} Q ${f1(cx)} ${f1(cy)} ${f1(x2)} ${f1(y2)}" fill="none" stroke="#2F6BFF" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>` +
      `<path d="M ${f1(h1[0])} ${f1(h1[1])} L ${f1(x2)} ${f1(y2)} L ${f1(h2[0])} ${f1(h2[1])}" fill="none" stroke="#2F6BFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  }

  /**
   * state: {
   *   page: true            draw a hint of the web page under the overlay
   *   circle: 0..1          circle scale (grows from the corner)
   *   taker:  { dx, dy, pose, notes }           notes = count held
   *   wallet: { dx, dy, inside }
   *   giver:  { at:[x,y], angle, pose, notes, notesDrop }
   *   annotate: SVG drawn on top (arrows)
   * }
   */
  function scene(state, opts) {
    opts = Object.assign({ id: 'ph', page: true }, opts);
    const st = state;
    const out = [];

    if (opts.page) {
      // A faint web page underneath, so the corner placement reads.
      out.push(`<rect width="${W}" height="${H}" fill="#F7F5F0"/>`);
      out.push(`<rect x="0" y="0" width="${W}" height="54" fill="#EFECE5"/>`);
      out.push(`<rect x="24" y="20" width="90" height="14" rx="7" fill="#DCD8CF"/>`);
      for (let i = 0; i < 4; i++) out.push(`<rect x="${300 + i * 70}" y="22" width="48" height="10" rx="5" fill="#DCD8CF"/>`);
      out.push(`<rect x="24" y="90" width="300" height="20" rx="6" fill="#E3DFD6"/>`);
      for (let i = 0; i < 6; i++) out.push(`<rect x="24" y="${130 + i * 22}" width="${360 - (i % 3) * 50}" height="10" rx="5" fill="#E8E5DE"/>`);
      out.push(`<rect x="24" y="270" width="250" height="120" rx="10" fill="#E8E5DE"/>`);
      out.push(`<rect x="296" y="270" width="250" height="120" rx="10" fill="#E8E5DE"/>`);
    }

    const c = Math.max(0, st.circle == null ? 1 : st.circle);
    if (c > 0) {
      // Grows from the top-right corner.
      const cx = W + (CIRCLE.x - W) * c;
      const cy = CIRCLE.y * c;
      const r = CIRCLE.r * c;
      out.push(`<defs><clipPath id="${opts.id}-clip"><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}"/></clipPath></defs>`);
      out.push(`<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${R.MINT}"/>`);
      // sketchy accent dots like the reference
      if (c > 0.9) {
        const dots = [[-150, -60], [-142, -48], [-160, -40], [120, 150], [132, 160], [-70, 175]];
        for (const [dx, dy] of dots) out.push(`<circle cx="${f1(cx + dx)}" cy="${f1(cy + dy)}" r="2" fill="#2E9E6E"/>`);
      }

      const inner = [];

      // Wallet hand (from the right, mirrored), below.
      if (st.wallet) {
        const w = st.wallet;
        const wr = [WALLET_WRIST[0] + (w.dx || 0), WALLET_WRIST[1] + (w.dy || 0)];
        const walletSvg = R.group(`translate(${WALLET_ON_PALM[0]} ${WALLET_ON_PALM[1]}) scale(0.82) rotate(${w.tilt || 0})`, R.wallet(w.inside == null ? 4 : w.inside));
        const hp = Object.assign({}, pose('wallet.hold'), { between: walletSvg });
        inner.push(R.group(`translate(${f1(wr[0])} ${f1(wr[1])}) rotate(${w.rot || 0}) scale(${-S} ${S})`, R.sleeve(360, 20, R.INK) + R.hand(hp).svg));
      }

      // Taking hand (from the left).
      if (st.taker) {
        const t = st.taker;
        const tw = [TAKER_WRIST[0] + (t.dx || 0), TAKER_WRIST[1] + (t.dy || 0)];
        const tp = pose(t.pose || 'taker.relaxed');
        let notes = t.notes
          ? R.group(`translate(${NOTE_ON_TAKER[0]} ${NOTE_ON_TAKER[1]}) rotate(${t.noteRot == null ? 84 : t.noteRot}) scale(0.92)`, R.noteStack(t.notes, 0.8))
          : '';
        if (st.notes && st.notes.holder === 'taker') {
          notes = notesIn(st.notes, `scale(${f1(1 / S)}) rotate(${-(t.rot || 0)}) translate(${f1(-tw[0])} ${f1(-tw[1])})`);
        }
        const hp = Object.assign({}, tp, { between: notes });
        inner.push(R.group(`translate(${f1(tw[0])} ${f1(tw[1])}) rotate(${t.rot || 0}) scale(${S})`, R.sleeve(360, 20) + R.hand(hp).svg));
      }

      // Giving top hand (from the right, mirrored).
      if (st.giver) {
        const gv = st.giver;
        const gp = pose(gv.pose || 'giver.ready');
        // Notes hang from the pinch point: their near edge between thumb and index.
        const h0 = R.hand(gp);
        const pp = [(h0.tips[0][0] + h0.thumbTip[0]) / 2, (h0.tips[0][1] + h0.thumbTip[1]) / 2];
        const nr = gv.noteRot == null ? 90 : gv.noteRot;
        const na = (nr * Math.PI) / 180;
        let notes = gv.notes
          ? R.group(`translate(${f1(pp[0] + Math.cos(na) * 22)} ${f1(pp[1] + Math.sin(na) * 22)}) rotate(${nr}) scale(0.92)`, R.noteStack(gv.notes, 0.8))
          : '';
        const wr = wristForPinch(gv.at, gv.angle || 0, gp);
        if (st.notes && st.notes.holder === 'giver') {
          notes = notesIn(st.notes, `scale(${f1(-1 / S)} ${f1(1 / S)}) rotate(${-(gv.angle || 0)}) translate(${f1(-wr[0])} ${f1(-wr[1])})`);
        }
        const hp = Object.assign({}, gp, { between: notes, front: ['index'] });
        inner.push(R.group(`translate(${f1(wr[0])} ${f1(wr[1])}) rotate(${gv.angle || 0}) scale(${-S} ${S})`, R.sleeve(360, 20, R.INK) + R.hand(hp).svg));
      }

      out.push(`<g clip-path="url(#${opts.id}-clip)">${inner.join('')}</g>`);
    }

    if (st.annotate) out.push(st.annotate);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${out.join('')}</svg>`;
  }

  const api = { W, H, CIRCLE, S, TAKER_WRIST, WALLET_WRIST, scene, pose, mix, arrow, arcArrow, wristForPinch, takerNotesSpot, giverNotesSpot };
  root.PurchaseHandsScene = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
