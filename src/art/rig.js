/*
 * Purchase Hands rig: procedural ink-style hands seen from above.
 *
 * A hand is drawn from a small set of numbers (finger curl, spread, thumb
 * angle and bend), so an animation library can tween those numbers and every
 * in-between frame is still a proper hand. Hands point RIGHT with the wrist at
 * (0, 0); `thumbSide` -1 puts the thumb on top (−y), +1 below.
 *
 * Works in Node (storyboard build) and the browser (globalThis.PurchaseHandsRig).
 */
(function (root) {
  'use strict';

  const INK = '#161616';
  const PAPER = '#FFFDF7';
  const MINT = '#62D3A1';
  const NOTE = '#E4F5EA';
  const LINE = 3.2;
  const FINE = 1.8;

  const f1 = (n) => Math.round(n * 10) / 10;
  const P = (p) => `${f1(p[0])} ${f1(p[1])}`;
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
  const lerp = (a, b, t) => a + (b - a) * t;
  const deg = (d) => (d * Math.PI) / 180;
  const dir = (a) => [Math.cos(a), Math.sin(a)];

  const fill = (d, color = PAPER, w = LINE) =>
    `<path d="${d}" fill="${color}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const stroke = (d, w = FINE) =>
    `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const group = (t, inner) => `<g transform="${t}">${inner}</g>`;
  /** Several shapes drawn as one silhouette: all outlines first, then all fills. */
  const union = (ds, color = PAPER) =>
    ds.map((d) => `<path d="${d}" fill="${INK}" stroke="${INK}" stroke-width="${LINE * 2}" stroke-linejoin="round"/>`).join('') +
    ds.map((d) => `<path d="${d}" fill="${color}"/>`).join('');

  /**
   * A tapered limb with a rounded tip, from `base` along `ang` (radians).
   * `bulge` swells the sides a little at the middle joint for an organic look.
   */
  function limb(base, ang, len, wb, wt, bulge = 1.2) {
    const d = dir(ang);
    const n = [-d[1], d[0]];
    const tip = add(base, d, len);
    const r = wt / 2;
    const b0 = add(base, d, -5);
    const bl = add(b0, n, wb / 2);
    const br = add(b0, n, -wb / 2);
    const tl = add(add(tip, d, -r), n, r);
    const tr = add(add(tip, d, -r), n, -r);
    const midW = (wb + wt) / 4 + bulge;
    const m = add(base, d, len * 0.45);
    const ml = add(m, n, midW);
    const mr = add(m, n, -midW);
    const cl = add(tl, d, r * 1.35);
    const cr = add(tr, d, r * 1.35);
    return {
      d: `M ${P(bl)} Q ${P(ml)} ${P(tl)} C ${P(cl)} ${P(cr)} ${P(tr)} Q ${P(mr)} ${P(br)} Z`,
      tip,
      d0: d,
      n,
    };
  }

  // Finger layout on the knuckle line (thumbSide = -1): index nearest the thumb.
  const FINGERS = [
    { name: 'index', at: [60, -17], ang: -7, len: 40, wb: 12.5, wt: 10.5 },
    { name: 'middle', at: [63, -5.5], ang: -1, len: 45, wb: 12.5, wt: 10.5 },
    { name: 'ring', at: [61.5, 6], ang: 5, len: 42, wb: 12, wt: 10 },
    { name: 'pinky', at: [56.5, 16.5], ang: 12, len: 33, wb: 10.5, wt: 8.8 },
  ];

  /**
   * Hand parameters (all optional):
   *  curl:   [index, middle, ring, pinky] 0 = straight … 1 = folded over
   *  spread: 0 … 1 fans the fingers apart
   *  thumb:  { angle (deg, from the wrist line), bend (deg), reach 0…1 }
   *  face:   'palm' (palm towards the viewer: creases) | 'back' (nails, knuckles)
   *  thumbSide: -1 (thumb toward −y) | 1
   *  front:  draw these fingers after `between` (e.g. notes the hand holds)
   *  between: SVG inserted between the palm and the fingers listed in `front`
   */
  function hand(params) {
    const p = Object.assign(
      {
        curl: [0, 0, 0, 0],
        spread: 0.3,
        thumb: { angle: -40, bend: 10, reach: 1 },
        face: 'palm',
        thumbSide: -1,
        front: [],
        between: '',
        thumbFront: false,
      },
      params
    );
    const parts = { palm: '', fingers: [], thumb: '' };

    // Palm: wrist (34 wide) widening to the knuckles (50 wide).
    const palmD = 'M 0 -17 C 20 -20 40 -26 60 -23 C 66 -12 66 8 58 23 C 40 25 20 21 0 17 Z';
    parts.palm = '';
    if (p.face === 'palm') {
      parts.palm +=
        stroke('M 20 -6 C 30 -2 40 -2 50 -8') + stroke('M 24 8 C 34 10 44 8 52 4');
    } else {
      // tendons / knuckle hints on the back of the hand
      parts.palm += stroke('M 34 -6 L 50 -10', 1.5) + stroke('M 34 5 L 50 4', 1.5);
    }

    const tips = [];
    FINGERS.forEach((F, i) => {
      const c = Math.max(0, Math.min(1, p.curl[i] || 0));
      const ang = deg(F.ang + (i - 1.3) * 7 * (p.spread - 0.3));
      const base = F.at;
      // Folding a finger over (towards or away from the viewer) foreshortens it.
      const len = F.len * (1 - 0.6 * c);
      const wt = F.wt + 2.4 * c;
      const L = limb(base, ang, len, F.wb, wt, 1.1 + c);
      let svg = fill(L.d);
      if (p.face === 'palm') {
        if (c < 0.45) {
          // joint creases across the finger
          for (const t of [0.42, 0.72]) {
            const m = add(base, L.d0, len * t);
            svg += stroke(`M ${P(add(m, L.n, F.wb * 0.28))} L ${P(add(m, L.n, -F.wb * 0.28))}`, 1.4);
          }
        } else {
          // folded over: we see the back of the fingertip (nail) and a knuckle fold
          const nb = add(L.tip, L.d0, -wt * 0.9);
          svg += stroke(`M ${P(add(nb, L.n, wt * 0.3))} Q ${P(add(L.tip, L.d0, -wt * 0.25))} ${P(add(nb, L.n, -wt * 0.3))}`, 1.5);
          const k = add(base, L.d0, len * 0.35);
          svg += stroke(`M ${P(add(k, L.n, F.wb * 0.35))} Q ${P(add(k, L.d0, 2.5))} ${P(add(k, L.n, -F.wb * 0.35))}`, 1.4);
        }
      } else {
        if (c < 0.5) {
          // nail near the tip
          const nb = add(L.tip, L.d0, -wt * 1.05);
          const nl = add(nb, L.n, wt * 0.26);
          const nr = add(nb, L.n, -wt * 0.26);
          const nt = add(L.tip, L.d0, -wt * 0.35);
          svg += stroke(`M ${P(nl)} Q ${P(add(nt, L.n, wt * 0.3))} ${P(nt)} Q ${P(add(nt, L.n, -wt * 0.3))} ${P(nr)}`, 1.4);
          const k = add(base, L.d0, len * 0.42);
          svg += stroke(`M ${P(add(k, L.n, F.wb * 0.22))} Q ${P(add(k, L.d0, -2))} ${P(add(k, L.n, -F.wb * 0.22))}`, 1.3);
        } else {
          // curled under: just knuckle bumps
          const k = add(base, L.d0, len * 0.55);
          svg += stroke(`M ${P(add(k, L.n, F.wb * 0.3))} Q ${P(add(k, L.d0, 3))} ${P(add(k, L.n, -F.wb * 0.3))}`, 1.4);
        }
      }
      parts.fingers.push({ name: F.name, svg });
      tips.push(L.tip);
    });

    // Thumb: two segments from the side of the palm.
    const t = Object.assign({ angle: -40, bend: 10, reach: 1 }, p.thumb);
    const tb = [24, -20];
    const a1 = deg(t.angle);
    const seg1 = limb(tb, a1, 25 * lerp(0.7, 1, t.reach), 17, 14, 0.8);
    const a2 = deg(t.angle + t.bend);
    const seg2 = limb(add(seg1.tip, seg1.d0, -6), a2, 24 * lerp(0.6, 1, t.reach), 14, 11.5, 0.6);
    let thumbLines = '';
    if (p.face === 'back') {
      const nb = add(seg2.tip, seg2.d0, -12);
      const nt = add(seg2.tip, seg2.d0, -4);
      thumbLines += stroke(`M ${P(add(nb, seg2.n, 3.4))} Q ${P(add(nt, seg2.n, 3.6))} ${P(nt)} Q ${P(add(nt, seg2.n, -3.6))} ${P(add(nb, seg2.n, -3.4))}`, 1.4);
    } else {
      const j = add(seg1.tip, seg1.d0, -5);
      thumbLines += stroke(`M ${P(add(j, seg1.n, 4.5))} L ${P(add(j, seg1.n, -4.5))}`, 1.4);
    }
    // Palm and thumb as one silhouette when the thumb is behind what the hand
    // holds; otherwise the thumb is its own silhouette on top.
    const palmLines = parts.palm;
    if (p.thumbFront) {
      parts.palm = union([palmD]) + palmLines;
      parts.thumb = union([seg1.d, seg2.d]) + thumbLines;
    } else {
      parts.palm = union([palmD, seg1.d, seg2.d]) + palmLines + thumbLines;
      parts.thumb = '';
    }
    const thumbTip = seg2.tip;

    // Assemble: fingers behind or in front of whatever the hand holds.
    const behind = parts.fingers.filter((f) => !p.front.includes(f.name)).map((f) => f.svg).join('');
    const inFront = parts.fingers.filter((f) => p.front.includes(f.name)).map((f) => f.svg).join('');
    // Thumb below instead of above: mirror the hand across the wrist line,
    // but not what it holds (`between` stays in the caller's coordinates).
    const flip = (pt) => (p.thumbSide === 1 ? [pt[0], -pt[1]] : pt);
    const m = (inner) => (p.thumbSide === 1 && inner ? group('scale(1 -1)', inner) : inner);
    const svg = m(parts.palm + behind) + p.between + m(inFront + parts.thumb);
    return { svg, tips: tips.map(flip), thumbTip: flip(thumbTip) };
  }

  function sleeve(length = 340, half = 20, color = PAPER) {
    // Detail lines in the opposite tone so they show on a dark sleeve too.
    const detail = color === INK ? PAPER : INK;
    const dl = (d, w) => `<path d="${d}" fill="none" stroke="${detail}" stroke-width="${w}" stroke-linecap="round"/>`;
    return (
      fill(`M ${-length} ${-half} L -6 ${-half} Q 2 ${-half} 2 ${-half + 6} L 2 ${half - 6} Q 2 ${half} -6 ${half} L ${-length} ${half} Z`, color) +
      // shirt cuff peeking out
      fill(`M -14 ${-half + 1} L 4 ${-half + 3} Q 8 ${-half + 4} 8 ${-half + 9} L 8 ${half - 9} Q 8 ${half - 4} 4 ${half - 3} L -14 ${half - 1} Z`) +
      dl(`M -34 ${-half + 6} L -32 ${-half + 13}`, 1.6) +
      dl(`M -40 ${-half + 6} L -38 ${-half + 13}`, 1.6) +
      dl(`M -46 ${-half + 6} L -44 ${-half + 13}`, 1.6)
    );
  }

  /** One banknote lying flat, centred on (0,0), 56 × 28. */
  function note() {
    return (
      `<rect x="-28" y="-14" width="56" height="28" rx="2.5" fill="${NOTE}" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>` +
      `<rect x="-22" y="-9" width="44" height="18" rx="1.5" fill="none" stroke="${INK}" stroke-width="1.2"/>` +
      `<ellipse cx="0" cy="0" rx="5.5" ry="5.5" fill="${MINT}" stroke="${INK}" stroke-width="1.2"/>`
    );
  }

  /** `count` notes fanned slightly, centred on (0,0). */
  function noteStack(count, spread = 1) {
    let out = '';
    for (let i = 0; i < count; i++) {
      const k = i - (count - 1) / 2;
      out += group(`translate(${f1(k * 3 * spread)} ${f1(-k * 2 * spread)}) rotate(${f1(k * 5 * spread)})`, note());
    }
    return out;
  }

  /**
   * Open wallet seen from above, long side horizontal, the note pocket along
   * its top edge with `inside` notes standing up out of it. 84 × 50.
   */
  function wallet(inside = 4) {
    let peek = '';
    for (let i = 0; i < inside; i++) {
      peek += group(
        `translate(${f1(-15 + i * 9)} -24) rotate(${f1(-7 + i * 4)})`,
        `<rect x="-17" y="-12" width="34" height="22" rx="2" fill="${NOTE}" stroke="${INK}" stroke-width="2.2"/>` +
          `<ellipse cx="0" cy="-3" rx="3.6" ry="3.6" fill="${MINT}" stroke="${INK}" stroke-width="1"/>`
      );
    }
    return (
      peek +
      fill('M -42 -18 L 42 -18 Q 46 -18 46 -14 L 46 26 Q 46 30 42 30 L -42 30 Q -46 30 -46 26 L -46 -14 Q -46 -18 -42 -18 Z', INK) +
      `<path d="M -40 -12 L 40 -12 L 40 24 L -40 24 Z" fill="none" stroke="${PAPER}" stroke-width="1.3" stroke-dasharray="3.5 3"/>` +
      `<path d="M 0 -18 L 0 30" stroke="${PAPER}" stroke-width="1.6"/>` +
      `<path d="M -36 -18 L 36 -18" stroke="#3a3a3a" stroke-width="3"/>`
    );
  }

  const api = { INK, PAPER, MINT, NOTE, LINE, FINE, hand, sleeve, note, noteStack, wallet, fill, stroke, group, union, f1 };
  root.PurchaseHandsRig = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
