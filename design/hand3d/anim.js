/* The purchase animation, eye-line (45°) view, inside the mint corner circle.

   Grips follow the reference videos (design/reference/, not in git):
     - Your hand (giving): wrist straight, hand turned like a handshake so the palm faces left and the
       thumb is up. The four fingers curl round behind the notes, the thumb is on the face towards you,
       and the notes stand up out of the hand facing you, curled a little across their width.
     - Their hand (receiving): the mirror of that, palm facing right. Reaching in, the palm is turned
       diagonally; once it closes on the notes it is fully sideways. Their fingers hook over the top
       of the notes onto the face towards you, the thumb is behind.

   Story (≈1.6 s):
     circle pops in → your hand comes straight up holding the notes out → their hand comes straight
     down, fingers over the top edge, and closes → your thumb lifts, you let go and drop back
     → their hand lifts away with the notes → circle pops out.

   Everything is a pure function of time t, so frames can be rendered in any order. */
import * as THREE from 'three';
import { loadHand, note } from './rig.js';

export const MINT = '#62D3A1';
export const NOTES = 3;
const NOTE_W = 0.156, NOTE_H = 0.066; // a real banknote is about 15.6 × 6.6 cm
const BEND = 0.004; // how far the long edges curl towards the thumb (m)
const STACK = 0.003; // thickness of the 3-note stack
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

const SPREAD = [-1, 0, 1, 2]; // fingers together
// Bent at the knuckles only, so the fingers make a flat back for the notes (pads facing the thumb).
const giverFingers = (prox) => FN.map((_, i) => [prox, -8, -6, SPREAD[i]]);
// Their index and middle the same; ring and pinky tucked into the palm.
const takerFingers = (prox) => FN.map((_, i) => (i < 2 ? [prox, -8, -6, SPREAD[i]] : [prox, -75, -45, SPREAD[i]]));

// Poses (degrees). null = worked out at load time (see createAnim); fill in to freeze a result.
export const POSES = {
  // (solved at load time with Hand.solveThumb and frozen here; set one to null to solve it again)
  // your fingers bent 90° at the knuckles behind the notes, thumb pressing the front
  giverHold: { fingers: [[-85, -8, -6, -1], [-85, -8, -6, 0], [-85, -8, -6, 1], [-85, -8, -6, 2]], thumb: [[-20, 11, 45], [-2, 75, 37], [0, 72, 0]] },
  // thumb lifted 1.4 cm off the notes
  giverRelease: { fingers: [[-85, -8, -6, -1], [-85, -8, -6, 0], [-85, -8, -6, 1], [-85, -8, -6, 2]], thumb: [[-13, 27, 45], [-4, 75, 19], [0, 82, 0]] },
  // their index and middle over the front, ring and pinky tucked, thumb 1.5 cm back
  takerReach: { fingers: [[-85, -8, -6, -1], [-85, -8, -6, 0], [-85, -75, -45, 1], [-85, -75, -45, 2]], thumb: [[56, 38, 20], [-19, 78, 1], [5, 72, 0]] },
  // ...and the thumb closed on the back of the notes
  takerHold: { fingers: [[-85, -8, -6, -1], [-85, -8, -6, 0], [-85, -75, -45, 1], [-85, -75, -45, 2]], thumb: [[33, 38, 36], [5, 78, 1], [0, 88, 0]] },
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
  giverIn: [0.05, 0.5],
  takerIn: [0.2, 0.56], // their hand comes in high, palm turned diagonally
  takerTurn: [0.56, 0.68], // turns fully sideways as it comes down to just above the notes
  takerDown: [0.68, 0.78], // slides straight down onto the notes
  grip: [0.76, 0.88], // thumb closes behind the notes
  release: [0.86, 0.96], // your thumb lifts off
  giverDown: [0.94, 1.1], // you slide down off the notes
  giverOut: [1.1, 1.38],
  takerOut: [1.0, 1.38],
  circleOut: [1.42, 1.56],
  end: 1.58,
};

// Pads of the given fingers' first and middle segments: the surface the notes rest against.
function pads(h, list) {
  const ps = list.flatMap((i) => [h.pad(`${FN[i]}-phalanx-proximal`, 0.5, 0), h.pad(`${FN[i]}-phalanx-intermediate`, 0.5, 0)]);
  const P = ps.reduce((s, p) => s.add(p.p), new THREE.Vector3()).multiplyScalar(1 / ps.length);
  const n = ps.reduce((s, p) => s.add(p.n), new THREE.Vector3()).normalize();
  return { P, n };
}

// Lift the notes' plane so every finger capsule inside the notes' outline stays on the finger side.
function clearPlane(h, P, n, a, centre) {
  const w = new THREE.Vector3().crossVectors(n, a).normalize();
  let top = -Infinity;
  for (const ch of FINGER_CAPSULES) {
    if (ch.joints[0].endsWith('metacarpal')) continue; // the palm sits beside the notes' edge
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
        pen += Math.max(0, STACK / 2 + c.r + 0.0015 - rel.dot(n)) * 4;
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
  // Wrists stay straight: the forearm is always in line with the hand.
  taker.addForearm({ length: 0.34 });
  giver.addForearm({ length: 0.34, sleeve: 0x161616, cuff: 0.085 });

  const C = new THREE.Vector3(0, 0.08, 0);
  const LEFT = new THREE.Vector3(-1, 0, 0);
  const TO_CAMERA = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2);
  const deg = THREE.MathUtils.degToRad;
  // Notes standing up, leaning away from you by phi; N is the face towards you, X runs up the notes.
  const notesFrame = (phi) => ({
    X: new THREE.Vector3(0, Math.cos(deg(phi)), -Math.sin(deg(phi))),
    N: new THREE.Vector3(0, Math.sin(deg(phi)), Math.cos(deg(phi))),
  });
  const forearmDir = (h) => { const [a, b] = h.forearmWorld(); return b.sub(a).normalize(); };
  const palmDir = (h) => {
    h.holder.updateMatrixWorld(true);
    return h.frame.back.clone().negate().transformDirection(h.arm.matrixWorld);
  };
  function intrusion(h, X, N) {
    const ZW = new THREE.Vector3().crossVectors(X, N).normalize();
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

  /* --- your grip: search finger curl, the notes' lean and the grip's turn in the plane,
         with the wrist straight; want the palm facing left and the arm coming up from below. --- */
  const giverLocal = (prox, theta) => {
    giver.setPose({ fingers: giverFingers(prox) });
    const { P, n } = pads(giver, [0, 1, 2, 3]);
    // up the notes = towards the index finger (frame.across points to the pinky)
    let a = giver.frame.across.clone().negate();
    a = a.sub(n.clone().multiplyScalar(a.dot(n))).normalize().applyAxisAngle(n, deg(theta));
    const w = new THREE.Vector3().crossVectors(n, a).normalize();
    const pinky = giver.pad(`${FN[3]}-phalanx-proximal`, 0.5, 0).p;
    const knuckles = FN.map((f) => giver.at(`${f}-phalanx-proximal`)).reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(0.25);
    const tips = FN.map((f) => giver.at(`${f}-tip`)).reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(0.25);
    const toTips = tips.clone().sub(knuckles).dot(w) > 0 ? w.clone() : w.clone().negate();
    // bottom edge just below the pinky; the near edge at the knuckles, the notes running out over the fingers
    let centre = P.clone().add(a.clone().multiplyScalar(pinky.clone().sub(P).dot(a) - 0.014 + NOTE_W / 2));
    centre = centre.add(toTips.clone().multiplyScalar(knuckles.clone().sub(centre).dot(toTips) + 0.006 + NOTE_H / 2));
    const top = clearPlane(giver, P, n, a, centre);
    centre = centre.add(n.clone().multiplyScalar(top + STACK / 2 + 0.0004));
    return { prox, theta, a, n, centre, P };
  };
  let gBest = null;
  for (const prox of [-85, -92]) {
    for (let theta = -15; theta <= 15; theta += 5) {
      const L = giverLocal(prox, theta);
      for (const phi of [0, 10, 20, 25, 30]) {
        const { X, N } = notesFrame(phi);
        giver.alignTo(L.centre, L.a, L.n, C, X, N);
        // also: how squarely the notes face the camera (45° above), so they read clearly
        const score = forearmDir(giver).dot(new THREE.Vector3(0, -0.3, 1).normalize())
          + 0.8 * palmDir(giver).dot(LEFT) + 0.6 * N.dot(TO_CAMERA) - 20 * intrusion(giver, X, N) - 0.002 * Math.abs(theta);
        if (!gBest || score > gBest.score) gBest = { score, phi, L };
      }
    }
  }
  const { X, N } = notesFrame(gBest.phi);
  const gL = giverLocal(gBest.L.prox, gBest.L.theta);

  /* --- their grip: same idea, mirrored; fingers on the face towards you, thumb behind. --- */
  const takerLocal = (prox, theta) => {
    taker.setPose({ fingers: takerFingers(prox) });
    const { P, n } = pads(taker, [0, 1]);
    let a = taker.frame.across.clone().negate(); // up the notes = towards their index finger
    a = a.sub(n.clone().multiplyScalar(a.dot(n))).normalize().applyAxisAngle(n, deg(theta));
    const index = taker.pad(`${FN[0]}-phalanx-proximal`, 0.5, 0).p;
    const w = new THREE.Vector3().crossVectors(n, a).normalize();
    const knuckles = [0, 1].map((i) => taker.at(`${FN[i]}-phalanx-proximal`)).reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(0.5);
    const tips = [0, 1].map((i) => taker.at(`${FN[i]}-tip`)).reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(0.5);
    const toTips = tips.clone().sub(knuckles).dot(w) > 0 ? w.clone() : w.clone().negate();
    // their index 1.4 cm below the top edge; the notes' near edge at their knuckles
    let centre = P.clone().add(a.clone().multiplyScalar(index.clone().sub(P).dot(a) + 0.01 - NOTE_W / 2));
    centre = centre.add(toTips.clone().multiplyScalar(knuckles.clone().sub(centre).dot(toTips) + 0.006 + NOTE_H / 2));
    const top = clearPlane(taker, P, n, a, centre);
    centre = centre.add(n.clone().multiplyScalar(top + STACK / 2 + 0.0004));
    return { prox, theta, a, n, centre, P };
  };
  let tBest = null;
  const RIGHT = new THREE.Vector3(1, 0, 0);
  for (const prox of [-85, -92]) {
    for (let theta = -15; theta <= 15; theta += 5) {
      const L = takerLocal(prox, theta);
      taker.alignTo(L.centre, L.a, L.n, C, X, N.clone().negate());
      const score = forearmDir(taker).dot(new THREE.Vector3(0, 0.35, -1).normalize())
        + 0.8 * palmDir(taker).dot(RIGHT) - 20 * intrusion(taker, X, N) - 0.002 * Math.abs(theta);
      if (!tBest || score > tBest.score) tBest = { score, L };
    }
  }
  const tL = takerLocal(tBest.L.prox, tBest.L.theta);

  /* --- thumbs --- */
  // The thumb presses the face opposite the given fingers' middle segments (towards the fingertips),
  // where a thumb naturally meets fingers bent at the knuckles.
  const thumbOnFace = (h, L, list) => {
    const target = list.map((i) => h.pad(`${FN[i]}-phalanx-intermediate`, 0.6, 0).p).reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / list.length);
    const rel = target.clone().sub(L.centre);
    const onFace = L.centre.clone().add(rel.sub(L.n.clone().multiplyScalar(rel.dot(L.n))));
    return onFace.add(L.n.clone().multiplyScalar(STACK / 2 + THUMB_R + 0.0018));
  };
  if (!POSES.giverHold) {
    const fingers = giverFingers(gL.prox);
    giver.setPose({ fingers });
    const goal = thumbOnFace(giver, gL, [1, 2]);
    const r = giver.solveThumb(fingers, () => goal, { starts: 80, wide: true, avoid: thumbAvoid(giver, gL.centre, gL.n, gL.a) });
    POSES.giverHold = r.pose;
    giver.solved = r.mm;
  }
  if (!POSES.giverRelease) {
    giver.setPose(POSES.giverHold);
    const away = giver.at('thumb-tip').add(gL.n.clone().multiplyScalar(0.014));
    POSES.giverRelease = giver.solveThumb(POSES.giverHold.fingers, () => away, { seed: POSES.giverHold.thumb, wide: true }).pose;
  }
  if (!POSES.takerHold) {
    const fingers = takerFingers(tL.prox);
    taker.setPose({ fingers });
    const goal = thumbOnFace(taker, tL, [0, 1]);
    const r = taker.solveThumb(fingers, () => goal, { starts: 80, wide: true, avoid: thumbAvoid(taker, tL.centre, tL.n, tL.a) });
    POSES.takerHold = r.pose;
    taker.solved = r.mm;
  }
  if (!POSES.takerReach) {
    // fingers as they will hold, thumb 1.5 cm further back so the notes can slide in between
    taker.setPose(POSES.takerHold);
    const away = taker.at('thumb-tip').add(tL.n.clone().multiplyScalar(0.015));
    POSES.takerReach = taker.solveThumb(POSES.takerHold.fingers, () => away, { seed: POSES.takerHold.thumb, wide: true }).pose;
  }

  // Final placements at the hand-off.
  giver.setPose(POSES.giverHold);
  giver.alignTo(gL.centre, gL.a, gL.n, C, X, N);
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  taker.setPose(POSES.takerHold);
  taker.alignTo(tL.centre, tL.a, tL.n, C, X, N.clone().negate());
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };
  const giverArm = forearmDir(giver), takerArm = forearmDir(taker);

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

  /* --- paths: straight lines along each forearm --- */
  const shift = (at, d) => ({ p: at.p.clone().add(d), q: at.q.clone() });
  const giverFrom = shift(giverAt, giverArm.clone().multiplyScalar(0.34));
  // Letting go: slide straight down off the notes (fingers along the back), then back the way you came.
  const giverDown = shift(giverAt, X.clone().multiplyScalar(-0.085));
  const giverTo = shift(giverDown, giverArm.clone().multiplyScalar(0.34));
  // Their hand comes in high, palm turned 35° (diagonal, ready to receive), turns sideways as it
  // comes down to just above the notes, then slides straight down onto them and closes.
  const reachTurn = new THREE.Quaternion().setFromAxisAngle(takerArm, deg(35));
  const UPV = X.clone(); // straight up the notes
  const takerAbove = shift(takerAt, UPV.clone().multiplyScalar(0.07)); // sideways, clear of the top edge
  const takerReady = { p: takerAt.p.clone().add(UPV.clone().multiplyScalar(0.12)), q: takerAt.q.clone().premultiply(reachTurn) };
  const takerFrom = shift(takerReady, takerArm.clone().multiplyScalar(0.3).add(new THREE.Vector3(0, 0.04, 0)));
  const takerTo = shift(takerAt, takerArm.clone().multiplyScalar(0.32).add(new THREE.Vector3(0, 0.06, 0)));

  const place = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };

  function at(t) {
    // You
    const gIn = ease.out(seg(t, ...T.giverIn));
    const gDown = ease.inOut(seg(t, ...T.giverDown));
    const gOut = ease.in(seg(t, ...T.giverOut));
    if (gOut > 0) place(giver, giverDown, giverTo, gOut);
    else if (gDown > 0) place(giver, giverAt, giverDown, gDown);
    else place(giver, giverFrom, giverAt, gIn);
    giver.setPose(mixPose(POSES.giverHold, POSES.giverRelease, ease.out(seg(t, ...T.release))));
    giver.holder.visible = t > T.giverIn[0] && gOut < 1;

    // Them
    const kIn = ease.out(seg(t, ...T.takerIn));
    const kTurn = ease.inOut(seg(t, ...T.takerTurn));
    const kDown = ease.inOut(seg(t, ...T.takerDown));
    const kGrip = ease.inOut(seg(t, ...T.grip));
    const kOut = ease.in(seg(t, ...T.takerOut));
    if (kOut > 0) place(taker, takerAt, takerTo, kOut);
    else if (kDown > 0) place(taker, takerAbove, takerAt, kDown);
    else if (kTurn > 0) place(taker, takerReady, takerAbove, kTurn);
    else place(taker, takerFrom, takerReady, kIn);
    taker.setPose(mixPose(POSES.takerReach, POSES.takerHold, kGrip));
    taker.holder.visible = t > T.takerIn[0] && kOut < 1;

    // The notes stay with you until their thumb has closed, then go with them.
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
    solved: { giver: { prox: gL.prox, theta: gL.theta, phi: gBest.phi }, taker: { prox: tL.prox, theta: tL.theta }, giverMiss: giver.solved, takerMiss: taker.solved },
  };
}
