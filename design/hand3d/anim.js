/* The purchase animation, eye-line (45°) view, inside the mint corner circle.

   Story (≈2.7 s):
     circle grows → their hand comes down from the top, opens palm-up (fingers together)
     → your right hand comes up from the bottom holding 3 notes (thumb under, index on top)
     → lays them across their palm → their thumb closes on the notes, you let go
     → their hand leaves upwards with the notes, yours drops away → circle shrinks.

   Everything is a pure function of time t, so frames can be rendered in any order. */
import * as THREE from 'three';
import { loadHand, note } from './rig.js';

export const MINT = '#62D3A1';
export const NOTES = 3;

// Poses (degrees). Thumb angles come from Hand.solveThumb (see solvePoses in anim.html).
export const POSES = {
  takerRelaxed: { fingers: [[-22, -26, -12, 0], [-24, -28, -14, 0], [-28, -30, -16, 0], [-32, -34, -18, 0]], thumb: [[0, 4, 0], [0, 8, 0], [0, 10, 0]] },
  takerOpen: { fingers: [[-2, -2, -2, -3], [0, -1, -1, 0], [-2, -2, -2, 2], [-4, -3, -3, 4]], thumb: [[4, -2, 0], [2, 4, 0], [0, 6, 0]] },
  // Solved once with Hand.solveThumb (set to null to solve again after changing the layout):
  // their thumb resting on top of the notes, kept wholly above them
  takerHold: { fingers: [[-2, -2, -2, -3], [0, -1, -1, 0], [-2, -2, -2, 2], [-4, -3, -3, 4]], thumb: [[-27, 13, 24], [-49, -30, 29], [-30, 55, 0]] },
  // your thumb on top of the notes, index underneath
  giverPinch: { fingers: [[-8, -10, -6, 0], [-10, -12, -6, 0], [-16, -20, -10, -2], [-22, -26, -14, -4]], thumb: [[-37, -19, 58], [-10, 6, -4], [-7, -6, 0]] },
  // your thumb lifted 1.2 cm off the notes
  giverRelease: { fingers: [[-8, -10, -6, 0], [-10, -12, -6, 0], [-16, -20, -10, -2], [-22, -26, -14, -4]], thumb: [[-37, -3, 39], [-10, -10, 28], [-7, 8, 0]] },
};

// Hand volume as capsules between joints (radius in metres), for keeping notes out of the hands.
export const FINGER_CAPSULES = [];
for (const f of ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']) {
  FINGER_CAPSULES.push({ joints: [`${f}-metacarpal`, `${f}-phalanx-proximal`], r: 0.011 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`], r: 0.0085 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-intermediate`, `${f}-phalanx-distal`], r: 0.0078 });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-distal`, `${f}-tip`], r: 0.007 });
}
export const THUMB_R = 0.0085;
export const CAPSULES = [
  ...FINGER_CAPSULES,
  { joints: ['thumb-metacarpal', 'thumb-phalanx-proximal'], r: 0.012 },
  { joints: ['thumb-phalanx-proximal', 'thumb-phalanx-distal'], r: 0.0095 },
  { joints: ['thumb-phalanx-distal', 'thumb-tip'], r: THUMB_R },
  { joints: ['wrist', 'middle-finger-metacarpal'], r: 0.014 },
];
const STACK = 0.003; // thickness of the 3-note stack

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
  takerIn: [0.05, 0.4],
  takerOpen: [0.24, 0.5],
  giverIn: [0.26, 0.72],
  lay: [0.72, 0.88],
  grip: [0.88, 1.04],
  release: [0.96, 1.07], // your thumb lifts off the notes
  lift: [1.04, 1.12], // your hand drops away from under the notes (they are theirs now)
  giverOut: [1.12, 1.48],
  takerOut: [1.16, 1.54],
  circleOut: [1.56, 1.7],
  end: 1.72,
};

export async function createAnim(scene, assetBase) {
  const taker = await loadHand('right', assetBase);
  const giver = await loadHand('right', assetBase);
  scene.add(taker.holder, giver.holder);
  // Forearms run out past the circle, so neither hand floats. Yours wears a dark sleeve.
  taker.addForearm({ length: 0.34 });
  giver.addForearm({ length: 0.34, sleeve: 0x161616, cuff: 0.085 });

  /* --- giver pinch: thumb pad under the notes, index pad on top, notes sticking out of the thumb side --- */
  // Palm up, fingers nearly flat: the notes lie on the index and middle fingers, the thumb presses on top.
  const fP = [[-8, -10, -6, 0], [-10, -12, -6, 0], [-16, -20, -10, -2], [-22, -26, -14, -4]];
  const GRIP_SEG = 'index-finger-phalanx-intermediate';
  if (!POSES.giverPinch) {
    // Thumb tip joint sits one thumb-radius (8.5 mm) below the bottom of the stack (3 mm thick).
    POSES.giverPinch = giver.solveThumb(fP, () => {
      const pd = giver.pad(GRIP_SEG, 0.3);
      return pd.p.clone().add(pd.n.clone().multiplyScalar(STACK + THUMB_R + 0.0004));
    }, { starts: 40 }).pose;
  }
  giver.setPose(POSES.giverPinch);
  const pd = giver.pad(GRIP_SEG, 0.3);
  const gN = pd.n.clone();                                  // from index pad towards the thumb
  const gC = pd.p.clone().add(gN.clone().multiplyScalar(STACK / 2 + 0.0002)); // middle of the stack
  let gX = giver.frame.fwd.clone();                         // notes stick out past the fingertips
  gX = gX.sub(gN.clone().multiplyScalar(gX.dot(gN))).normalize();
  // Letting go: the thumb drops 1.2 cm away from the notes (searched from the pinch so it moves
  // smoothly); the fingers stay; the hand then slides back.
  if (!POSES.giverRelease) {
    giver.setPose(POSES.giverPinch);
    const away = giver.at('thumb-tip').add(gN.clone().multiplyScalar(0.012));
    POSES.giverRelease = giver.solveThumb(POSES.giverPinch.fingers, () => away, { seed: POSES.giverPinch.thumb }).pose;
    giver.setPose(POSES.giverPinch);
  }

  /* --- taker grip: notes rest on top of the open fingers, thumb pressing on top --- */
  taker.setPose(POSES.takerOpen);
  const bed0 = taker.pad('middle-finger-phalanx-proximal', 0.2, 0);
  const tN = bed0.n.clone().add(taker.pad('index-finger-phalanx-proximal', 0.2, 0).n).normalize();
  // Lift the resting plane to the highest point of any finger (capsule tops), so nothing pokes through.
  let top = -Infinity;
  for (const ch of FINGER_CAPSULES) {
    const a = taker.at(ch.joints[0]), b = taker.at(ch.joints[1]);
    for (let s = 0; s <= 4; s++) top = Math.max(top, a.clone().lerp(b, s / 4).sub(bed0.p).dot(tN) + ch.r);
  }
  const tC = bed0.p.clone().add(tN.clone().multiplyScalar(top + STACK / 2 + 0.0004));
  if (!POSES.takerHold) {
    // The whole thumb must stay above the notes, not just its tip.
    const notesTop = STACK / 2;
    const avoid = () => {
      let pen = 0;
      for (const [j0, j1, r] of [['thumb-phalanx-proximal', 'thumb-phalanx-distal', 0.0095], ['thumb-phalanx-distal', 'thumb-tip', THUMB_R]]) {
        const a = taker.at(j0), b = taker.at(j1);
        for (let s = 0; s <= 4; s++) {
          const h = a.clone().lerp(b, s / 4).sub(tC).dot(tN);
          if (h > -0.03) pen += Math.max(0, notesTop + r - h) * 4;
        }
      }
      return pen;
    };
    POSES.takerHold = taker.solveThumb(POSES.takerOpen.fingers, () =>
      tC.clone().add(tN.clone().multiplyScalar(STACK / 2 + THUMB_R + 0.0004)).sub(taker.frame.fwd.clone().multiplyScalar(0.006)),
    { starts: 40, avoid }).pose;
  }
  taker.setPose(POSES.takerOpen);
  let tX = taker.frame.fwd.clone().negate();               // from their fingertips back towards their wrist
  tX = tX.sub(tN.clone().multiplyScalar(tX.dot(tN))).normalize();

  /* --- world layout at the moment of the hand-off --- */
  // Notes lie flat (normal up), long side pointing away from you. Your fingers hold the near end,
  // the far half lies on their fingers.
  const UP = new THREE.Vector3(0, 1, 0);
  // From you towards them: away and slightly right. Your arm comes in from the bottom-left,
  // theirs reaches down from the top.
  const AWAY = new THREE.Vector3(0.18, 0, -1).normalize();
  const noteCentre = new THREE.Vector3(0, 0.06, 0);
  const NOTE_W = 0.156, NOTE_H = 0.066; // a real banknote is about 15.6 × 6.6 cm
  giver.setPose(POSES.giverPinch);
  // Thumb on top of the notes, index underneath (gN points from the index pad to the thumb → up).
  giver.alignTo(gC, gX, gN, noteCentre.clone().sub(AWAY.clone().multiplyScalar(NOTE_W / 2 - 0.014)), AWAY, UP);
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  taker.setPose(POSES.takerOpen);
  const takerSpot = noteCentre.clone().add(AWAY.clone().multiplyScalar(0.05));
  taker.alignTo(tC, tX, tN, takerSpot, AWAY, UP);
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };

  /* --- notes: built in the giver's hand, handed over to the taker --- */
  const notes = new THREE.Group();
  notes.matrixAutoUpdate = false;
  scene.add(notes);
  const nx = AWAY.clone(), nn = UP.clone(), nz = new THREE.Vector3().crossVectors(nx, nn).normalize();
  for (let i = 0; i < NOTES; i++) {
    const k = i - (NOTES - 1) / 2;
    const xi = nx.clone().applyAxisAngle(nn, k * 0.06);
    const zi = new THREE.Vector3().crossVectors(xi, nn).normalize();
    note(notes, xi, nn, zi, noteCentre.clone().add(nn.clone().multiplyScalar(k * 0.0011)).add(zi.clone().multiplyScalar(k * 0.004)), NOTE_W, NOTE_H);
  }
  // Notes relative to each hand's holder at the hand-off.
  const holderInv = (h, at) => new THREE.Matrix4().compose(at.p, at.q, new THREE.Vector3(1, 1, 1)).invert();
  const notesInGiver = holderInv(giver, giverAt);
  const notesInTaker = holderInv(taker, takerAt);

  /* --- paths: where each hand starts and ends --- */
  const offset = (at, d, tilt) => ({
    p: at.p.clone().add(d),
    q: at.q.clone().premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...tilt))),
  });
  // Their hand comes down from the far side; yours comes in level from your side, above their fingers,
  // so the notes never cross a hand. After letting go you slide back the way you came.
  // Paths run along the line between the two people (AWAY), so each arm moves the way it points.
  const back = AWAY.clone().negate();
  const along = (v, k, up) => v.clone().multiplyScalar(k).add(new THREE.Vector3(0, up, 0));
  const takerFrom = offset(takerAt, along(AWAY, 0.32, 0.09), [-0.35, 0, 0]);
  const takerTo = offset(takerAt, along(AWAY, 0.34, 0.1), [-0.3, 0, 0]);
  const giverFrom = offset(giverAt, along(back, 0.32, 0.03), [0.12, 0, 0]);
  const giverLift = offset(giverAt, new THREE.Vector3(0, 0.03, 0), [0, 0, 0]); // just above their fingers
  // Your thumb has lifted off the top; drop a little (less than the thumb lifted) so the index
  // leaves the underside, then slide straight back towards you.
  const giverUp = offset(giverAt, along(back, 0.015, -0.006), [0, 0, 0]);
  const giverTo = offset(giverAt, along(back, 0.36, -0.006), [0, 0, 0]);

  const place = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };

  function at(t) {
    // Taker
    const kIn = ease.out(seg(t, ...T.takerIn));
    const kOut = ease.in(seg(t, ...T.takerOut));
    if (kOut > 0) place(taker, takerAt, takerTo, kOut);
    else place(taker, takerFrom, takerAt, kIn);
    let tp = mixPose(POSES.takerRelaxed, POSES.takerOpen, ease.inOut(seg(t, ...T.takerOpen)));
    tp = mixPose(tp, POSES.takerHold, ease.inOut(seg(t, ...T.grip)));
    taker.setPose(tp);
    taker.holder.visible = t > T.takerIn[0] && kOut < 1;

    // Giver
    const gIn = ease.out(seg(t, ...T.giverIn));
    const gLay = ease.inOut(seg(t, ...T.lay));
    const gUp = ease.out(seg(t, ...T.lift));
    const gOut = ease.in(seg(t, ...T.giverOut));
    if (gOut > 0) place(giver, giverUp, giverTo, gOut);
    else if (gUp > 0) place(giver, giverAt, giverUp, gUp);
    else if (gLay > 0) place(giver, giverLift, giverAt, gLay);
    else place(giver, giverFrom, giverLift, gIn);
    giver.setPose(mixPose(POSES.giverPinch, POSES.giverRelease, ease.out(seg(t, ...T.release))));
    giver.holder.visible = t > T.giverIn[0] && gOut < 1;

    // Notes follow the giver until the taker's thumb has closed, then the taker.
    const holder = t < T.grip[1] ? giver : taker;
    const local = holder === giver ? notesInGiver : notesInTaker;
    holder.holder.updateMatrixWorld(true);
    notes.matrix.copy(holder.holder.matrixWorld).multiply(local);
    notes.matrixWorldNeedsUpdate = true;
    notes.visible = holder.holder.visible;
  }

  /* Collision check: for every note, how deep any part of either hand sinks into it.
     Fingers, thumb and palm are capsules (see CAPSULES). Returns the worst overlaps (mm) at time t;
     contact is allowed, overlap is not. */
  const CHAINS = CAPSULES;

  function overlaps(t, tolerance = 0.0008) {
    at(t);
    const out = [];
    notes.updateMatrixWorld(true);
    for (const g of notes.children) {
      if (!notes.visible) break;
      const card = g.children[0];
      card.updateMatrixWorld(true);
      const m = card.matrixWorld;
      const c = new THREE.Vector3().setFromMatrixPosition(m);
      const ex = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize();
      const ey = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
      const ez = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
      const halfW = card.geometry.parameters.width / 2, halfH = card.geometry.parameters.depth / 2;
      for (const [name, h] of [['taker', taker], ['giver', giver]]) {
        if (!h.holder.visible) continue;
        for (const ch of CHAINS) {
          const a = h.world(ch.joints[0]), b = h.world(ch.joints[1]);
          for (let s = 0; s <= 4; s++) {
            const p = a.clone().lerp(b, s / 4).sub(c);
            const u = p.dot(ex), w = p.dot(ez), d = Math.abs(p.dot(ey));
            // only where the capsule is over the note (shrunk by the radius so edges can be gripped)
            if (Math.abs(u) > halfW || Math.abs(w) > halfH) continue;
            const depth = ch.r - d - tolerance;
            if (depth > 0) out.push({ hand: name, part: ch.joints[1], mm: +(depth * 1000).toFixed(1) });
          }
        }
      }
    }
    // keep the worst per hand/part
    const worst = {};
    for (const o of out) {
      const k = o.hand + ':' + o.part;
      if (!worst[k] || worst[k].mm < o.mm) worst[k] = o;
    }
    return Object.values(worst).sort((x, y) => y.mm - x.mm);
  }

  // Circle scale over time (0..1).
  function circle(t) {
    if (t < T.circleOut[0]) return ease.back(seg(t, ...T.circleIn));
    return 1 - ease.in(seg(t, ...T.circleOut));
  }

  // `still`: the moment that best shows the hand-off (used as the reduced-motion still).
  return { at, circle, overlaps, duration: T.end, still: T.grip[0] + 0.06, hands: { taker, giver }, notes, layout: { noteCentre } };
}
