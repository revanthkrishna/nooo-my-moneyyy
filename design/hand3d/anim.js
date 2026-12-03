/* The purchase animation, eye-line (45°) view, inside the mint corner circle.

   Grips follow the reference videos (design/reference/, not in git):
     - Your hand (giving) holds the notes up: thumb on the face towards you, the four fingers
       together behind them, curled round. The notes curl a little across their width.
     - Their hand (receiving) comes in from above, back of the hand showing: index and middle
       fingers on top of the notes, thumb underneath, ring and pinky tucked in.

   Story (≈1.6 s):
     circle pops in → their hand comes straight down from the top, ready to take
     → your hand comes straight up from the bottom holding the notes out to them
     → their fingers settle on the notes and the thumb closes → your thumb lifts, you let go
     → their hand leaves upwards with the notes, yours drops back → circle pops out.

   Everything is a pure function of time t, so frames can be rendered in any order. */
import * as THREE from 'three';
import { loadHand, note } from './rig.js';

export const MINT = '#62D3A1';
export const NOTES = 3;
const NOTE_W = 0.156, NOTE_H = 0.066; // a real banknote is about 15.6 × 6.6 cm
const BEND = 0.004; // how far the long edges curl towards the thumb (m)
const STACK = 0.003; // thickness of the 3-note stack
const TAKE_IN = 0.014; // how far in from the far edge their fingers pinch
export const THUMB_R = 0.0085;

// Hand volume as capsules between joints (radius in metres), for keeping notes out of the hands.
const FN = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
export const FINGER_CAPSULES = [];
for (const f of FN) {
  FINGER_CAPSULES.push({ joints: [`${f}-metacarpal`, `${f}-phalanx-proximal`], r: 0.011 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`], r: 0.0085 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-intermediate`, `${f}-phalanx-distal`], r: 0.0078 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-distal`, `${f}-tip`], r: 0.007 });
}
export const THUMB_CAPSULES = [
  { joints: ['thumb-metacarpal', 'thumb-phalanx-proximal'], r: 0.012 },
  { joints: ['thumb-phalanx-proximal', 'thumb-phalanx-distal'], r: 0.0095 },
  { joints: ['thumb-phalanx-distal', 'thumb-tip'], r: THUMB_R },
];
export const CAPSULES = [...FINGER_CAPSULES, ...THUMB_CAPSULES, { joints: ['wrist', 'middle-finger-metacarpal'], r: 0.014 }];
const FOREARM_R = 0.03;

// Poses (degrees). Thumbs are solved (Hand.solveThumb) so they press on the notes from the other side.
export const POSES = {
  // Your hand: four fingers together, curled round behind the notes.
  // (thumbs solved with Hand.solveThumb; set thumb to null to solve again after changing the layout)
  giverHold: { fingers: [[-16, -12, -38, -1], [-16, -12, -38, 0], [-18, -14, -40, 1], [-20, -16, -42, 2]], thumb: [[-33, 26, 41], [-35, -25, -3], [-23, -23, 0]] },
  // thumb lifted 1.4 cm off the notes
  giverRelease: { fingers: [[-16, -12, -38, -1], [-16, -12, -38, 0], [-18, -14, -40, 1], [-20, -16, -42, 2]], thumb: [[-33, 34, 41], [-26, -24, 10], [-28, -15, 0]] },
  // Their hand: index and middle out over the notes, ring and pinky tucked in.
  takerRelaxed: { fingers: [[-26, -30, -14, 0], [-28, -32, -16, 0], [-50, -60, -36, 0], [-56, -66, -40, 0]], thumb: [[6, -4, 0], [0, 6, 0], [0, 8, 0]] },
  // fingers as in takerHold, thumb opened 1.5 cm below the notes
  takerReady: { fingers: [[-30, -30, -12, -2], [-32, -32, -12, 0], [-62, -72, -44, 0], [-66, -78, -48, 0]], thumb: [[-20, 53, 49], [-32, -20, 24], [20, 57, 0]] },
  takerHold: { fingers: [[-30, -30, -12, -2], [-32, -32, -12, 0], [-62, -72, -44, 0], [-66, -78, -48, 0]], thumb: [[-20, 37, 59], [-32, -4, 20], [10, 58, 0]] },
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const ease = {
  out: (x) => 1 - Math.pow(1 - x, 3),
  in: (x) => x * x * x,
  inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  back: (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
};
const lerp = (a, b, k) => a + (b - a) * k;
export function mixPose(a, b, k) {
  const m = (x, y) => (Array.isArray(x) ? x.map((v, i) => m(v, y[i])) : lerp(x, y, k));
  return { fingers: m(a.fingers, b.fingers), thumb: m(a.thumb, b.thumb) };
}

// Timings in seconds.
export const T = {
  circleIn: [0, 0.15],
  takerIn: [0.04, 0.42],
  giverIn: [0.2, 0.72],
  settle: [0.72, 0.84], // their fingers come down onto the notes
  grip: [0.78, 0.92], // their thumb closes
  release: [0.9, 1.0], // your thumb lifts off
  giverOut: [1.0, 1.34],
  takerOut: [1.04, 1.4],
  circleOut: [1.42, 1.56],
  end: 1.58,
};

/* A "card grip": the notes lie on the pads of some fingers, every finger stays on that side,
   the thumb presses from the other side. Returns the grip in the hand's model space:
   mid = a point on the middle of the stack, n = normal pointing from the fingers to the thumb. */
function cardGrip(h, fingers, list, seg_, t) {
  h.setPose({ fingers });
  const pads = list.map((i) => h.pad(`${FN[i]}-${seg_}`, t, 0));
  const P = pads.reduce((s, p) => s.add(p.p), new THREE.Vector3()).multiplyScalar(1 / pads.length);
  const n = pads.reduce((s, p) => s.add(p.n), new THREE.Vector3()).normalize();
  return { P, n, pads };
}

// Lift the plane so every finger capsule inside the notes' outline stays below it.
function clearPlane(h, P, n, a, centre) {
  const w = new THREE.Vector3().crossVectors(n, a).normalize();
  let top = -Infinity;
  for (const ch of FINGER_CAPSULES) {
    if (ch.joints[0].endsWith('metacarpal')) continue; // the palm sits behind the notes' edge
    const p0 = h.at(ch.joints[0]), p1 = h.at(ch.joints[1]);
    for (let s = 0; s <= 6; s++) {
      const p = p0.clone().lerp(p1, s / 6);
      const rel = p.clone().sub(centre);
      if (Math.abs(rel.dot(a)) > NOTE_W / 2 + ch.r || Math.abs(rel.dot(w)) > NOTE_H / 2 + ch.r) continue;
      top = Math.max(top, p.sub(P).dot(n) + ch.r);
    }
  }
  return top;
}

// The thumb must stay on its side of the notes wherever it is over them (it may wrap round an edge).
function thumbAvoid(h, centre, n, a) {
  const w = new THREE.Vector3().crossVectors(n, a).normalize();
  return () => {
    let pen = 0;
    for (const c of THUMB_CAPSULES.slice(1)) {
      const p0 = h.at(c.joints[0]), p1 = h.at(c.joints[1]);
      for (let s = 0; s <= 4; s++) {
        const rel = p0.clone().lerp(p1, s / 4).sub(centre);
        if (Math.abs(rel.dot(a)) > NOTE_W / 2 + c.r || Math.abs(rel.dot(w)) > NOTE_H / 2 + c.r) continue;
        pen += Math.max(0, STACK / 2 + c.r - rel.dot(n)) * 4;
      }
    }
    return pen;
  };
}

export async function createAnim(scene, assetBase) {
  const taker = await loadHand('right', assetBase);
  const giver = await loadHand('right', assetBase);
  scene.add(taker.holder, giver.holder);
  // Forearms run out past the circle, so neither hand floats. Yours wears a dark sleeve.
  taker.addForearm({ length: 0.34 });
  giver.addForearm({ length: 0.34, sleeve: 0x161616, cuff: 0.085 });

  /* --- world frame of the notes at the hand-off ---
     Tilted towards you (30° up from flat towards them), long side running from you to them. */
  const PHI = THREE.MathUtils.degToRad(30);
  const X = new THREE.Vector3(0, Math.sin(PHI), -Math.cos(PHI)); // from your end to their end
  const N = new THREE.Vector3(0, Math.cos(PHI), Math.sin(PHI)); // the face towards you
  // Notes a little left of centre, so your hand (which holds their right edge) comes up the middle.
  const C = new THREE.Vector3(-0.045, 0.07, 0);

  /* --- your grip ---
     The notes lie along the front of your four fingers, from the knuckles outwards (the fingertips
     curl round the far edge); the long side runs across the fingers, pinky end at the bottom. */
  giver.setPose({ fingers: POSES.giverHold.fingers });
  const gPads = [0, 1, 2, 3].flatMap((i) => [giver.pad(`${FN[i]}-phalanx-proximal`, 0.5, 0), giver.pad(`${FN[i]}-phalanx-intermediate`, 0.5, 0)]);
  const g0 = {
    P: gPads.reduce((acc, p) => acc.add(p.p), new THREE.Vector3()).multiplyScalar(1 / gPads.length),
    pads: [0, 1, 2, 3].map((i) => giver.pad(`${FN[i]}-phalanx-proximal`, 0.6, 0)),
  };
  const gN = gPads.reduce((acc, p) => acc.add(p.n), new THREE.Vector3()).normalize();
  const knuckles = [0, 1, 2, 3].map((i) => giver.at(`${FN[i]}-phalanx-proximal`)).reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
  const giverLocal = (theta) => {
    // frame.across points to the pinky side; the notes run the other way, out past the index
    let a = giver.frame.across.clone().negate();
    a = a.sub(gN.clone().multiplyScalar(a.dot(gN))).normalize().applyAxisAngle(gN, THREE.MathUtils.degToRad(theta));
    const w = new THREE.Vector3().crossVectors(gN, a).normalize();
    const toTips = w.dot(giver.frame.fwd) > 0 ? w : w.clone().negate();
    const sPinky = g0.pads[3].p.clone().sub(g0.P).dot(a);
    const sKnuckle = knuckles.clone().sub(g0.P).dot(toTips);
    let centre = g0.P.clone()
      .add(a.clone().multiplyScalar(sPinky - 0.014 + NOTE_W / 2))
      .add(toTips.clone().multiplyScalar(sKnuckle + 0.004 + NOTE_H / 2));
    const top = clearPlane(giver, g0.P, gN, a, centre);
    centre = centre.add(gN.clone().multiplyScalar(top + STACK / 2 + 0.0004));
    return { a, centre };
  };

  /* --- their grip --- */
  const t0 = cardGrip(taker, POSES.takerHold.fingers, [0, 1], 'phalanx-intermediate', 0.75);
  const tN = t0.n.clone();
  const takerLocal = (theta) => {
    // long side: from their fingertips back towards their wrist (the notes come in along their fingers)
    let a = taker.frame.fwd.clone().negate();
    a = a.sub(tN.clone().multiplyScalar(a.dot(tN))).normalize().applyAxisAngle(tN, THREE.MathUtils.degToRad(theta));
    // they pinch the far end: grip 1.2 cm in from the edge, so the centre is towards you (−a)
    let centre = t0.P.clone().sub(a.clone().multiplyScalar(NOTE_W / 2 - TAKE_IN));
    const top = clearPlane(taker, t0.P, tN, a, centre);
    centre = centre.add(tN.clone().multiplyScalar(top + STACK / 2 + 0.0004));
    return { a, centre };
  };

  /* --- choose the grip angle and wrist bend that bring each arm in naturally --- */
  const forearmDir = (h) => {
    const [a, b] = h.forearmWorld();
    return b.sub(a).normalize();
  };
  // How deep the fingers, palm and forearm (not the thumb, posed later) sink into the notes' slab.
  const ZW = new THREE.Vector3().crossVectors(X, N).normalize();
  function intrusion(h) {
    let worst = 0;
    const caps = [...FINGER_CAPSULES, { joints: ['wrist', 'middle-finger-metacarpal'], r: 0.014 }]
      .map((c) => ({ a: h.world(c.joints[0]), b: h.world(c.joints[1]), r: c.r }));
    const [fa, fb] = h.forearmWorld();
    caps.push({ a: fa, b: fb, r: FOREARM_R });
    for (const c of caps) {
      for (let s = 0; s <= 6; s++) {
        const p = c.a.clone().lerp(c.b, s / 6).sub(C);
        if (Math.abs(p.dot(X)) > NOTE_W / 2 || Math.abs(p.dot(ZW)) > NOTE_H / 2) continue;
        worst = Math.max(worst, c.r + STACK / 2 - Math.abs(p.dot(N)));
      }
    }
    return Math.max(0, worst - 0.0008);
  }
  function bestPlacement(h, local, n, worldN, want, maxTheta) {
    let best = null;
    for (let theta = -maxTheta; theta <= maxTheta; theta += 5) {
      const L = local(theta);
      h.alignTo(L.centre, L.a, n, C, X, worldN);
      for (let side = -35; side <= 35; side += 7) {
        for (let lift = -60; lift <= 60; lift += 10) {
          h.setWristBend(side, lift);
          const d = forearmDir(h);
          // prefer the wanted direction, a wrist that is not bent much, and nothing inside the notes
          const score = d.dot(want) - 0.002 * (Math.abs(side) + Math.abs(lift)) - 0.001 * Math.abs(theta) - 20 * intrusion(h);
          if (!best || score > best.score) best = { score, theta, side, lift, L };
        }
      }
    }
    h.alignTo(best.L.centre, best.L.a, n, C, X, worldN);
    h.setWristBend(best.side, best.lift);
    return best;
  }
  giver.setPose(POSES.giverHold.thumb ? POSES.giverHold : { fingers: POSES.giverHold.fingers });
  const gBest = bestPlacement(giver, giverLocal, gN, N, new THREE.Vector3(0.12, -0.35, 1).normalize(), 35);
  taker.setPose({ fingers: POSES.takerHold.fingers });
  const tBest = bestPlacement(taker, takerLocal, tN, N.clone().negate(), new THREE.Vector3(0.12, 0.3, -1).normalize(), 45);

  /* --- thumbs: solved to press on the other face --- */
  if (!POSES.giverHold.thumb) {
    const mid = gBest.L.centre;
    // press on the face over the index and middle fingers, a little in from the bottom edge
    const target = g0.pads[0].p.clone().lerp(g0.pads[1].p, 0.5).add(gBest.L.a.clone().multiplyScalar(0.008));
    const onFace = mid.clone().add(target.sub(mid).sub(gN.clone().multiplyScalar(target.clone().sub(mid).dot(gN))));
    const r = giver.solveThumb(POSES.giverHold.fingers, () => onFace.clone().add(gN.clone().multiplyScalar(STACK / 2 + THUMB_R + 0.0018)),
      { starts: 60, avoid: thumbAvoid(giver, mid, gN, gBest.L.a) });
    POSES.giverHold = r.pose;
    giver.solved = r.mm;
  }
  if (!POSES.giverRelease) {
    giver.setPose(POSES.giverHold);
    const away = giver.at('thumb-tip').add(gN.clone().multiplyScalar(0.014));
    POSES.giverRelease = giver.solveThumb(POSES.giverHold.fingers, () => away, { seed: POSES.giverHold.thumb }).pose;
  }
  if (!POSES.takerHold.thumb) {
    const mid = tBest.L.centre.clone().add(tBest.L.a.clone().multiplyScalar(NOTE_W / 2 - TAKE_IN)); // the grip spot
    const target = t0.pads[0].p.clone().lerp(t0.pads[1].p, 0.5);
    const onFace = mid.clone().add(target.sub(mid).sub(tN.clone().multiplyScalar(target.clone().sub(mid).dot(tN))));
    const r = taker.solveThumb(POSES.takerHold.fingers, () => onFace.clone().add(tN.clone().multiplyScalar(STACK / 2 + THUMB_R + 0.0004)),
      { starts: 60, avoid: thumbAvoid(taker, tBest.L.centre, tN, tBest.L.a) });
    POSES.takerHold = r.pose;
    taker.solved = r.mm;
  }
  if (!POSES.takerReady) {
    taker.setPose(POSES.takerHold);
    const away = taker.at('thumb-tip').add(tN.clone().multiplyScalar(0.015));
    POSES.takerReady = taker.solveThumb(POSES.takerHold.fingers, () => away, { seed: POSES.takerHold.thumb }).pose;
  }

  // Final placements at the hand-off.
  giver.setPose(POSES.giverHold);
  giver.alignTo(gBest.L.centre, gBest.L.a, gN, C, X, N);
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  taker.setPose(POSES.takerHold);
  taker.alignTo(tBest.L.centre, tBest.L.a, tN, C, X, N.clone().negate());
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };

  /* --- notes: built at the hand-off, carried by you, then by them --- */
  const notes = new THREE.Group();
  notes.matrixAutoUpdate = false;
  scene.add(notes);
  for (let i = 0; i < NOTES; i++) {
    const k = i - (NOTES - 1) / 2;
    const xi = X.clone().applyAxisAngle(N, k * 0.035);
    const zi = new THREE.Vector3().crossVectors(xi, N).normalize();
    note(notes, xi, N.clone(), zi, C.clone().add(N.clone().multiplyScalar(k * 0.0011)), NOTE_W, NOTE_H, BEND);
  }
  const holderInv = (at) => new THREE.Matrix4().compose(at.p, at.q, new THREE.Vector3(1, 1, 1)).invert();
  const notesInGiver = holderInv(giverAt);
  const notesInTaker = holderInv(takerAt);

  /* --- paths: straight lines --- */
  const shift = (at, d) => ({ p: at.p.clone().add(d), q: at.q.clone() });
  // You come straight up from the bottom (along the notes' long side, so they slide in between
  // their fingers and thumb), and drop back the same way.
  const giverFrom = shift(giverAt, X.clone().multiplyScalar(-0.34));
  const giverTo = shift(giverAt, X.clone().multiplyScalar(-0.36).add(N.clone().multiplyScalar(-0.004)));
  // They come straight down from the top and wait with fingers 7 mm above where the notes will be,
  // then settle onto them; they leave straight up the way they came.
  const takerReady = shift(takerAt, N.clone().multiplyScalar(0.007));
  const takerFrom = shift(takerReady, X.clone().multiplyScalar(0.32).add(N.clone().multiplyScalar(0.03)));
  const takerTo = shift(takerAt, X.clone().multiplyScalar(0.34).add(N.clone().multiplyScalar(0.03)));

  const place = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };

  function at(t) {
    // Them
    const kIn = ease.out(seg(t, ...T.takerIn));
    const kSettle = ease.inOut(seg(t, ...T.settle));
    const kOut = ease.in(seg(t, ...T.takerOut));
    if (kOut > 0) place(taker, takerAt, takerTo, kOut);
    else if (kSettle > 0) place(taker, takerReady, takerAt, kSettle);
    else place(taker, takerFrom, takerReady, kIn);
    let tp = mixPose(POSES.takerRelaxed, POSES.takerReady, ease.inOut(seg(t, T.takerIn[0] + 0.1, T.takerIn[1])));
    tp = mixPose(tp, POSES.takerHold, ease.inOut(seg(t, ...T.grip)));
    taker.setPose(tp);
    taker.holder.visible = t > T.takerIn[0] && kOut < 1;

    // You
    const gIn = ease.out(seg(t, ...T.giverIn));
    const gOut = ease.in(seg(t, ...T.giverOut));
    if (gOut > 0) place(giver, giverAt, giverTo, gOut);
    else place(giver, giverFrom, giverAt, gIn);
    giver.setPose(mixPose(POSES.giverHold, POSES.giverRelease, ease.out(seg(t, ...T.release))));
    giver.holder.visible = t > T.giverIn[0] && gOut < 1;

    // The notes follow you until their thumb has closed, then them.
    const holder = t < T.grip[1] ? giver : taker;
    const local = holder === giver ? notesInGiver : notesInTaker;
    holder.holder.updateMatrixWorld(true);
    notes.matrix.copy(holder.holder.matrixWorld).multiply(local);
    notes.matrixWorldNeedsUpdate = true;
    notes.visible = holder.holder.visible;
  }

  /* --- collision checks ---
     overlaps(t): any part of either hand (or forearm) sinking into a note.
     handHand(t): the two hands/forearms passing through each other.
     Contact is allowed (0.8 mm), overlap is not. */
  const capsulesOf = (h) => {
    const list = CAPSULES.map((c) => ({ a: h.world(c.joints[0]), b: h.world(c.joints[1]), r: c.r, part: c.joints[1] }));
    const [fa, fb] = h.forearmWorld();
    list.push({ a: fa, b: fb, r: FOREARM_R, part: 'forearm' });
    return list;
  };

  function overlaps(t, tolerance = 0.0008) {
    at(t);
    const out = [];
    if (!notes.visible) return out;
    notes.updateMatrixWorld(true);
    for (const g of notes.children) {
      const card = g.children[0];
      card.updateMatrixWorld(true);
      const m = card.matrixWorld;
      const c = new THREE.Vector3().setFromMatrixPosition(m);
      const ex = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize();
      const ey = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
      const ez = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
      const { w: W, h: H, bend } = g.userData;
      for (const [name, h] of [['taker', taker], ['giver', giver]]) {
        if (!h.holder.visible) continue;
        for (const cap of capsulesOf(h)) {
          for (let s = 0; s <= 6; s++) {
            const p = cap.a.clone().lerp(cap.b, s / 6).sub(c);
            const u = p.dot(ex), w = p.dot(ez);
            if (Math.abs(u) > W / 2 || Math.abs(w) > H / 2) continue;
            const k = w / (H / 2);
            const d = Math.abs(p.dot(ey) - bend * k * k); // distance to the curled surface
            const depth = cap.r - d - tolerance;
            if (depth > 0) out.push({ hand: name, part: cap.part, mm: +(depth * 1000).toFixed(1) });
          }
        }
      }
    }
    const worst = {};
    for (const o of out) {
      const k = o.hand + ':' + o.part;
      if (!worst[k] || worst[k].mm < o.mm) worst[k] = o;
    }
    return Object.values(worst).sort((x, y) => y.mm - x.mm);
  }

  const segDist = (p1, q1, p2, q2) => {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    let s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
    let tt = (b * s + f) / e;
    if (tt < 0) { tt = 0; s = clamp01(-c / a); } else if (tt > 1) { tt = 1; s = clamp01((b - c) / a); }
    return p1.clone().add(d1.multiplyScalar(s)).distanceTo(p2.clone().add(d2.multiplyScalar(tt)));
  };
  function handHand(t, tolerance = 0.0008) {
    at(t);
    if (!taker.holder.visible || !giver.holder.visible) return null;
    let worst = null;
    const A = capsulesOf(taker), B = capsulesOf(giver);
    for (const a of A) for (const b of B) {
      const pen = a.r + b.r - segDist(a.a, a.b, b.a, b.b) - tolerance;
      if (pen > 0 && (!worst || pen > worst.mm / 1000)) worst = { taker: a.part, giver: b.part, mm: +(pen * 1000).toFixed(1) };
    }
    return worst;
  }

  // Circle scale over time (0..1).
  function circle(t) {
    if (t < T.circleOut[0]) return ease.back(seg(t, ...T.circleIn));
    return 1 - ease.in(seg(t, ...T.circleOut));
  }

  return {
    at, circle, overlaps, handHand,
    duration: T.end,
    still: T.grip[1] + 0.02, // the moment that best shows the hand-off (reduced-motion still)
    hands: { taker, giver }, notes,
    layout: { noteCentre: C },
    solved: { giver: gBest, taker: tBest, giverMiss: giver.solved, takerMiss: taker.solved },
  };
}
