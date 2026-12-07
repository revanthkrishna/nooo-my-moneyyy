/* The purchase animation, eye-line (45°) view, inside the mint corner circle.

   Grips follow the reference videos (design/reference/, not in git):
     - The notes stand upright, face towards you (IMG_6089, IMG_6090).
     - Your hand (giving) comes straight up from below, wrist straight, palm facing left. It holds
       the bottom of the notes: thumb pressing the front, fingers curled behind (IMG_6089, IMG_6092).
     - Their hand (receiving) comes down from above and holds the top the same way, turned upside
       down: thumb on the front, fingers behind (IMG_6090). It arrives open, turned diagonally.
   The finger shape is copied from a real hand with the hand tracker (design/hand3d/capture.html,
   IMG_6128 @ 3.25 s, saved in captured-poses.json), opened only as much as the notes need. The
   thumb starts from the captured one and is moved just enough to press on the notes.

   Story (≈1.6 s):
     circle pops in → their open hand comes down and waits → your hand comes straight up and
     brings the notes into it → it closes on them (the real motion, tracked from IMG_6128) → your
     thumb lifts and you slide down off them → their hand lifts away with the notes → circle pops out.

   Everything is a pure function of time t, so frames can be rendered in any order. */
import * as THREE from 'three';
import { loadHand, note } from './rig.js';

export const MINT = '#62D3A1';
export const NOTES = 3;
const NOTE_W = 0.156, NOTE_H = 0.066; // a real banknote is about 15.6 × 6.6 cm
const BEND = 0.004; // how far the long edges curl (m)
const STACK = 0.003; // thickness of the 3-note stack
export const THUMB_R = 0.0085;

// Hand volume as capsules between joints (radius in metres), for keeping notes out of the hands.
// Measured from the MakeHuman hand's skin (median distance of each bone's skin from the bone).
const FN = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const FINGER_R = { // [metacarpal, proximal, intermediate, distal]
  'index-finger': [0.013, 0.011, 0.0108, 0.0075],
  'middle-finger': [0.013, 0.0124, 0.0106, 0.0075],
  'ring-finger': [0.013, 0.0112, 0.009, 0.007],
  'pinky-finger': [0.012, 0.009, 0.0075, 0.006],
};
export const FINGER_CAPSULES = [];
for (const f of FN) {
  const r = FINGER_R[f];
  FINGER_CAPSULES.push({ joints: [`${f}-metacarpal`, `${f}-phalanx-proximal`], r: r[0] });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`], r: r[1] });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-intermediate`, `${f}-phalanx-distal`], r: r[2] });
  FINGER_CAPSULES.push({ joints: [`${f}-phalanx-distal`, `${f}-tip`], r: r[3] });
}
export const THUMB_CAPSULES = [
  { joints: ['thumb-metacarpal', 'thumb-phalanx-proximal'], r: 0.015 },
  { joints: ['thumb-phalanx-proximal', 'thumb-phalanx-distal'], r: 0.0105 },
  { joints: ['thumb-phalanx-distal', 'thumb-tip'], r: THUMB_R },
];
const PALM = { joints: ['wrist', 'middle-finger-metacarpal'], r: 0.017 };
export const CAPSULES = [...FINGER_CAPSULES, ...THUMB_CAPSULES, PALM];
const FOREARM_R = 0.03;
const POSE_BONES = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal',
  ...FN.flatMap((f) => [`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`])];

// Poses worked out at load time from the captured ones (exposed for inspection).
export const POSES = {};

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const ease = {
  out: (x) => 1 - Math.pow(1 - x, 3),
  in: (x) => x * x * x,
  inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  back: (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
};
const lerp = (a, b, k) => a + (b - a) * k;
// Per-bone rotations of a pose, so two poses can be blended smoothly.
function poseQuats(h, pose) {
  h.setPose(pose);
  return Object.fromEntries(POSE_BONES.map((n) => [n, h.bones[n].quaternion.clone()]));
}
function setBlend(h, A, B, k) {
  h.setPose({});
  for (const n of POSE_BONES) h.bones[n].quaternion.slerpQuaternions(A[n], B[n], k);
  h.root.updateMatrixWorld(true);
}

// Timings in seconds.
export const T = {
  circleIn: [0, 0.15],
  takerIn: [0.05, 0.45], // their open hand comes down first and waits, ready to receive
  giverIn: [0.22, 0.64], // your hand comes up and brings the notes into it
  wait: 0.05, // how far through the tracked reach their hand is while it waits (0 open … 1 closed)
  takerTurn: [0.45, 0.62], // while the notes come up, it turns square to them, still open
  takerClose: [0.66, 0.92], // once the notes are there it closes on them, as in the video
  grip: [0.82, 0.92], // the notes are theirs once it has closed
  release: [0.92, 1.0], // your thumb lifts off
  giverBack: [0.98, 1.12], // you slide down off the notes
  giverOut: [1.12, 1.38],
  takerOut: [1.06, 1.42],
  circleOut: [1.44, 1.56],
  end: 1.58,
};

// Inside the notes' outline (x along the short side, z along the long side), with margin r?
const inside = (rel, x, z, r) => Math.abs(rel.dot(x)) <= NOTE_H / 2 + r && Math.abs(rel.dot(z)) <= NOTE_W / 2 + r;

// How far any part of the hand (not the thumb) pokes in front of the plane (P, n) inside the
// notes' outline.
function aboveFingers(h, P, n, x, z, centre) {
  let top = -Infinity;
  for (const ch of [...FINGER_CAPSULES, PALM]) {
    const p0 = h.at(ch.joints[0]), p1 = h.at(ch.joints[1]);
    for (let s = 0; s <= 6; s++) {
      const p = p0.clone().lerp(p1, s / 6);
      const rel = p.clone().sub(centre);
      if (!inside(rel, x, z, ch.r)) continue;
      top = Math.max(top, p.sub(P).dot(n) + ch.r);
    }
  }
  return top;
}

// The thumb must stay in front of the notes wherever it is over them.
function thumbAvoid(h, centre, n, x) {
  const z = new THREE.Vector3().crossVectors(x, n).normalize();
  return () => {
    let pen = 0;
    for (const c of THUMB_CAPSULES.slice(1)) {
      const p0 = h.at(c.joints[0]), p1 = h.at(c.joints[1]);
      for (let s = 0; s <= 4; s++) {
        const rel = p0.clone().lerp(p1, s / 4).sub(centre);
        if (!inside(rel, x, z, c.r)) continue;
        pen += Math.max(0, STACK / 2 + c.r + 0.0012 - rel.dot(n)) * 4;
      }
    }
    return pen;
  };
}

export async function createAnim(scene, assetBase, captured = null) {
  captured = captured || await (await fetch(new URL('./captured-poses.json', import.meta.url))).json();
  const taker = await loadHand('right', assetBase);
  const giver = await loadHand('right', assetBase);
  scene.add(taker.holder, giver.holder);
  // Forearms run out past the circle, so neither hand floats. Yours wears a dark sleeve.
  // Wrists stay straight: the forearm is always in line with the hand.
  taker.addForearm({ length: 0.34 });
  giver.addForearm({ length: 0.34, sleeve: 0x161616, cuff: 0.085 });

  const C = new THREE.Vector3(0, 0.08, 0);
  const deg = THREE.MathUtils.degToRad;
  const LEFT = new THREE.Vector3(-1, 0, 0), RIGHT = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0);
  const TO_CAMERA = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2);
  const forearmDir = (h) => { const [a, b] = h.forearmWorld(); return b.sub(a).normalize(); };
  const palmDir = (h) => {
    h.holder.updateMatrixWorld(true);
    return h.frame.back.clone().negate().transformDirection(h.arm.matrixWorld);
  };

  /* --- the grip, in the hand's own space ---
     The notes lie on the pads of the curled index and middle fingers' outer segments; the thumb
     presses the other face (IMG_6133, IMG_6134). Frame: n = out of the notes towards the thumb, z = up the notes away from the wrist side
     (towards the index finger, turned by theta), x = n × z, across the notes.
     The fingers are the captured ones, opened by `open` (0 = as captured) if they would poke
     through the notes. */
  const FINGER_BONES = POSE_BONES.filter((n) => !n.startsWith('thumb'));
  const fingersOpen = (open) => {
    giver.setPose({});
    const quats = { ...captured.takerHold.quats };
    for (const n of FINGER_BONES) {
      const q = new THREE.Quaternion().fromArray(quats[n]);
      quats[n] = giver.rest[n].clone().slerp(q, 1 - open).toArray();
    }
    return { quats };
  };
  // Pads of the index and middle fingertips, and of the thumb (model space).
  const tipPads = (h) => ['index-finger', 'middle-finger'].map((f) => h.at(`${f}-phalanx-distal`).lerp(h.at(`${f}-tip`), 0.4))
    .reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(0.5);
  const thumbPad = (h) => h.at('thumb-phalanx-distal').lerp(h.at('thumb-tip'), 0.5);
  // Anything but the thumb in front of the notes (inside their outline)?
  const behind = (h, P, n, x, z, centre) => {
    let worst = 0;
    for (const ch of [...FINGER_CAPSULES, PALM]) {
      const p0 = h.at(ch.joints[0]), p1 = h.at(ch.joints[1]);
      for (let s = 0; s <= 6; s++) {
        const p = p0.clone().lerp(p1, s / 6);
        if (!inside(p.clone().sub(centre), x, z, ch.r)) continue;
        worst = Math.max(worst, p.sub(P).dot(n) + ch.r + STACK / 2);
      }
    }
    return worst;
  };
  /* --- fitting the notes into a grip ---
     For a hand pose, find the plane of the notes that the fingers touch from behind and the thumb
     from the front, with nothing passing through. Searched numerically (model space): n = towards
     the thumb, c = the point on the notes' middle plane under the thumb pad. */
  const NEAR = 0.045; // only the hand within this distance of the grip point counts while fitting
  const fitPlane = (h, n0) => {
    const Tp = thumbPad(h);
    const pts = [];
    for (const ch of [...FINGER_CAPSULES, ...THUMB_CAPSULES.slice(1), PALM]) {
      const p0 = h.at(ch.joints[0]), p1 = h.at(ch.joints[1]);
      const thumb = ch.joints[0].startsWith('thumb');
      for (let s = 0; s <= 6; s++) pts.push({ p: p0.clone().lerp(p1, s / 6), r: ch.r, thumb });
    }
    const frame = (v) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(v[0]), deg(v[1]), 0));
      return n0.clone().applyQuaternion(q).normalize();
    };
    const cost = (v) => {
      const n = frame(v), c = Tp.clone().sub(n.clone().multiplyScalar(v[2]));
      let pen = 0, fingerTop = -Infinity;
      for (const { p, r, thumb } of pts) {
        const rel = p.clone().sub(c);
        const d = rel.dot(n);
        if (rel.clone().sub(n.clone().multiplyScalar(d)).length() > NEAR) continue;
        if (thumb) pen += Math.max(0, STACK / 2 + r - d);
        else { pen += Math.max(0, d + STACK / 2 + r); fingerTop = Math.max(fingerTop, d + r); }
      }
      const gap = -STACK / 2 - fingerTop; // > 0: the fingers don't reach the notes
      return 100 * pen + 5 * Math.max(0, gap) + 0.5 * Math.abs(v[2] - (STACK / 2 + THUMB_R));
    };
    let v = [0, 0, STACK / 2 + THUMB_R], c0 = cost(v);
    for (let step = [16, 16, 0.01]; step[0] > 0.2;) {
      let imp = false;
      for (let i = 0; i < 3; i++) for (const sg of [1, -1]) {
        const w = v.slice(); w[i] += sg * step[i];
        const cw = cost(w);
        if (cw < c0) { c0 = cw; v = w; imp = true; }
      }
      if (!imp) step = step.map((x) => x / 2);
    }
    const n = frame(v);
    return { n, c: Tp.clone().sub(n.clone().multiplyScalar(v[2])), cost: c0 };
  };
  // Then the thumb: its tracked shape kept, swung from its base until the pad rests on the front face.
  const seatThumb = (h, pose, fit) => {
    h.setPose(pose);
    const pad0 = h.at('thumb-phalanx-distal').lerp(h.at('thumb-tip'), 0.5);
    const rel = pad0.clone().sub(fit.c);
    const goalT = fit.c.clone().add(rel.sub(fit.n.clone().multiplyScalar(rel.dot(fit.n)))).add(fit.n.clone().multiplyScalar(STACK / 2 + THUMB_R + 0.001));
    const avoid = () => {
      let pen = 0;
      for (const c of THUMB_CAPSULES.slice(1)) {
        const p0 = h.at(c.joints[0]), p1 = h.at(c.joints[1]);
        for (let s = 0; s <= 4; s++) {
          const r = p0.clone().lerp(p1, s / 4).sub(fit.c);
          const d = r.dot(fit.n);
          if (r.clone().sub(fit.n.clone().multiplyScalar(d)).length() > NEAR) continue;
          pen += Math.max(0, STACK / 2 + c.r + 0.0012 - d) * 4;
        }
      }
      return pen;
    };
    return h.swingThumb({ quats: pose.quats }, () => goalT, { avoid }).pose;
  };

  /* --- the notes in the world: upright, leaning back 25°, face towards you --- */
  const PHI = 25;
  const W = {
    out: new THREE.Vector3(0, Math.cos(deg(PHI)), -Math.sin(deg(PHI))),
    N: new THREE.Vector3(0, Math.sin(deg(PHI)), Math.cos(deg(PHI))),
  };
  W.X = new THREE.Vector3().crossVectors(W.N, W.out).normalize();
  // Anything passing through the notes (fingers/palm/arm must be behind, thumb in front).
  function intrusion(h) {
    let worst = 0;
    const caps = [...FINGER_CAPSULES, PALM, ...THUMB_CAPSULES.slice(1)].map((c) => ({ a: h.world(c.joints[0]), b: h.world(c.joints[1]), r: c.r, thumb: c.joints[0].startsWith('thumb') }));
    const [fa, fb] = h.forearmWorld();
    caps.push({ a: fa, b: fb, r: FOREARM_R, thumb: false });
    for (const c of caps) {
      for (let s = 0; s <= 6; s++) {
        const p = c.a.clone().lerp(c.b, s / 6).sub(C);
        if (!inside(p, W.X, W.out, 0)) continue;
        const d = p.dot(W.N);
        worst = Math.max(worst, c.thumb ? c.r + STACK / 2 - d : c.r + STACK / 2 + d);
      }
    }
    return Math.max(0, worst - 0.0008);
  }
  // Put a hand so its grip point lands on K with its notes-normal on N, turned by beta about N.
  const placeGrip = (h, fit, K, beta) => {
    const x0 = new THREE.Vector3().crossVectors(fit.n, Math.abs(fit.n.y) < 0.9 ? UP : RIGHT).normalize();
    const Xb = W.X.clone().applyAxisAngle(W.N, deg(beta));
    h.alignTo(fit.c, x0, fit.n, K, Xb, W.N);
  };
  const bestTurn = (h, fit, K, scoreFn) => {
    let best = null;
    for (let beta = -180; beta < 180; beta += 4) {
      placeGrip(h, fit, K, beta);
      const sc = scoreFn() - 20 * intrusion(h);
      if (!best || sc > best.score) best = { beta, score: sc, intr: intrusion(h) };
    }
    placeGrip(h, fit, K, best.beta);
    return best;
  };

  /* --- your hand: the C grip (IMG_6133/6134), thumb at the bottom centre, 3 cm up the notes --- */
  const GHOLD = { quats: captured.giverHold.quats };
  giver.setPose(GHOLD);
  const gN0 = thumbPad(giver).sub(tipPads(giver)).normalize();
  let gFit = fitPlane(giver, gN0);
  POSES.hold = seatThumb(giver, GHOLD, gFit);
  giver.setPose(POSES.hold);
  gFit = fitPlane(giver, gFit.n);
  const KBOT = C.clone().sub(W.out.clone().multiplyScalar(NOTE_W / 2 - 0.022));
  // the hand itself stays below the notes' bottom edge and under their middle, so it shows
  const handOff = (h, edge, sign) => {
    const palm = h.world('middle-finger-metacarpal').sub(C);
    return 8 * Math.max(0, sign * (palm.dot(W.out) - edge)) + 6 * Math.abs(palm.dot(W.X));
  };
  const gBest = bestTurn(giver, gFit, KBOT, () => forearmDir(giver).dot(new THREE.Vector3(0, -0.5, 1).normalize()) + 1.2 * palmDir(giver).dot(new THREE.Vector3(-0.7, -0.25, -0.65).normalize()) - handOff(giver, -NOTE_W / 2, 1));
  gBest.fitCost = gFit.cost;
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  const giverArm = forearmDir(giver);
  giver.setPose(POSES.hold);
  const lifted = giver.at('thumb-phalanx-distal').lerp(giver.at('thumb-tip'), 0.5).add(gFit.n.clone().multiplyScalar(0.014));
  POSES.release = giver.swingThumb(POSES.hold, () => lifted).pose;
  const Q = { hold: poseQuats(giver, POSES.hold), release: poseQuats(giver, POSES.release) };
  giver.setPose(POSES.hold);
  giver.holder.position.copy(giverAt.p); giver.holder.quaternion.copy(giverAt.q); giver.holder.updateMatrixWorld(true);

  /* --- their hand: the real reach-and-close from IMG_6128, frame by frame ---
     Fingers and the hand's turn follow the tracking (relative to the phone, which filmed from
     about where our camera is). One fixed turn makes the final grip hold the top centre of the
     upright notes, thumb in front; their thumb is opened just enough for the notes. */
  const SEQ = captured.takerClose.frames;
  const CAM_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -deg(45));
  const baseInv = taker.base.quaternion.clone().invert();
  const vidQ = (orient) => CAM_Q.clone().multiply(new THREE.Quaternion().fromArray(orient)).multiply(baseInv);
  const seqAt = (u) => {
    let i = 0;
    while (i < SEQ.length - 2 && SEQ[i + 1].u < u) i++;
    const A = SEQ[i], B = SEQ[i + 1], k = clamp01((u - A.u) / (B.u - A.u));
    const quats = {};
    for (const n of POSE_BONES) quats[n] = new THREE.Quaternion().fromArray(A.quats[n]).slerp(new THREE.Quaternion().fromArray(B.quats[n]), k);
    const orient = new THREE.Quaternion().fromArray(A.orient).slerp(new THREE.Quaternion().fromArray(B.orient), k);
    return { quats, orient };
  };
  const last = SEQ[SEQ.length - 1];
  const TLAST = { quats: last.quats };
  taker.setPose(TLAST);
  const tN0 = thumbPad(taker).sub(taker.at('index-finger-phalanx-intermediate')).normalize();
  let tFit = fitPlane(taker, tN0);
  POSES.takerHold = seatThumb(taker, TLAST, tFit);
  taker.setPose(POSES.takerHold);
  tFit = fitPlane(taker, tFit.n);
  const TAKER_HOLD_Q = poseQuats(taker, POSES.takerHold);
  const OPEN_Q = poseQuats(taker, { quats: SEQ[0].quats });
  taker.setPose(POSES.takerHold);
  const KTOP = C.clone().add(W.out.clone().multiplyScalar(NOTE_W / 2 - 0.018));
  const IMG_UP = new THREE.Vector3(0, 0.7, -0.7).normalize();
  const tBest = bestTurn(taker, tFit, KTOP, () => forearmDir(taker).dot(IMG_UP) + 1.2 * palmDir(taker).dot(new THREE.Vector3(0.55, -0.55, -0.6).normalize()) - handOff(taker, NOTE_W / 2, -1));
  tBest.fitCost = tFit.cost;
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };
  const CORR = takerAt.q.clone().multiply(vidQ(last.orient).invert());
  const Q_WAIT = CORR.clone().multiply(vidQ(seqAt(T.wait).orient.toArray()));
  const takerArm = forearmDir(taker);

  /* --- notes: built at the hand-off, carried by you, then by them --- */
  const notes = new THREE.Group();
  notes.matrixAutoUpdate = false;
  scene.add(notes);
  for (let i = 0; i < NOTES; i++) {
    const k = i - (NOTES - 1) / 2;
    const xi = W.out.clone().applyAxisAngle(W.N, k * 0.012); // long side up, barely fanned
    const zi = new THREE.Vector3().crossVectors(xi, W.N).normalize();
    note(notes, xi, W.N.clone(), zi, C.clone().add(W.N.clone().multiplyScalar(k * 0.0011)), NOTE_W, NOTE_H, BEND);
  }
  const holderInv = (at) => new THREE.Matrix4().compose(at.p, at.q, new THREE.Vector3(1, 1, 1)).invert();
  const notesInGiver = holderInv(giverAt);
  const notesInTaker = holderInv(takerAt);

  /* --- paths --- */
  const shift = (at, d) => ({ p: at.p.clone().add(d), q: at.q.clone() });
  const giverFrom = shift(giverAt, giverArm.clone().multiplyScalar(0.34));
  // Letting go: slide straight down off the notes, then away down your arm.
  const giverBack = shift(giverAt, W.out.clone().multiplyScalar(-0.08));
  const giverTo = shift(giverBack, giverArm.clone().multiplyScalar(0.34));
  const takerTo = shift(takerAt, takerArm.clone().multiplyScalar(0.32).add(new THREE.Vector3(0, 0.05, 0)));

  const place = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };

  // Where the notes are at time t: coming up in your hand, then at the hand-off spot.
  const notesNow = (t) => {
    if (t >= T.giverIn[1]) return { c: C.clone(), N: W.N.clone(), X: W.X.clone(), out: W.out.clone() };
    giver.holder.updateMatrixWorld(true);
    const M = giver.holder.matrixWorld.clone().multiply(notesInGiver);
    const R = new THREE.Matrix3().setFromMatrix4(M);
    return { c: C.clone().applyMatrix4(M), N: W.N.clone().applyMatrix3(R).normalize(), X: W.X.clone().applyMatrix3(R).normalize(), out: W.out.clone().applyMatrix3(R).normalize() };
  };
  // Does this finger (or the thumb) pass through the notes? Fingers belong behind, the thumb in front.
  const CHAINS = ['thumb', ...FN].map((f) => ({ f, bones: POSE_BONES.filter((n) => n.startsWith(f)), caps: CAPSULES.filter((c) => c.joints[0].startsWith(f) && !c.joints[0].endsWith('metacarpal') || (f === 'thumb' && c.joints[0] === 'thumb-phalanx-proximal')) }));
  const chainHits = (h, ch, nw) => {
    for (const c of ch.caps) {
      const a = h.world(c.joints[0]), b = h.world(c.joints[1]);
      for (let s = 0; s <= 4; s++) {
        const p = a.clone().lerp(b, s / 4).sub(nw.c);
        if (!inside(p, nw.X, nw.out, c.r)) continue;
        const d = p.dot(nw.N);
        if (ch.f === 'thumb' ? d < STACK / 2 + c.r - 0.0006 : d > -(STACK / 2 + c.r) + 0.0006) return true;
      }
    }
    return false;
  };
  // Keep each finger on its tracked path but stop it where it would touch the notes: ease it back
  // towards the open reaching pose (clear of the notes) only as far as needed.
  const settleFingers = (h, nw) => {
    for (const ch of CHAINS) {
      if (!chainHits(h, ch, nw)) continue;
      const tracked = Object.fromEntries(ch.bones.map((n) => [n, h.bones[n].quaternion.clone()]));
      const set = (k) => { for (const n of ch.bones) h.bones[n].quaternion.copy(OPEN_Q[n]).slerp(tracked[n], k); h.root.updateMatrixWorld(true); };
      let lo = 0, hi = 1;
      for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; set(mid); if (chainHits(h, ch, nw)) hi = mid; else lo = mid; }
      set(lo);
    }
  };

  // Their hand at time t of the reach: tracked fingers and turn, arriving along its arm.
  function takerReach(t) {
    // the tracked reach up to the waiting moment while it comes in, the rest as it closes
    const u = t < T.takerClose[0] ? T.wait * ease.out(seg(t, ...T.takerIn)) : T.wait + (1 - T.wait) * seg(t, ...T.takerClose);
    const f = seqAt(u);
    // Fingers: as tracked. Thumb: eased onto the front of the notes as it closes (the tracked
    // thumb of the mimed grip would pass through them). Turn: as tracked while coming in, then
    // square to the notes before they arrive.
    const wt = ease.inOut(seg(u, T.wait, 0.32)), wf = ease.inOut(seg(u, 0.5, 1));
    taker.setPose({});
    for (const n of POSE_BONES) taker.bones[n].quaternion.copy(f.quats[n]).slerp(TAKER_HOLD_Q[n], n.startsWith('thumb') ? wt : wf);
    taker.root.updateMatrixWorld(true);
    if (t < T.takerTurn[0]) taker.holder.quaternion.copy(CORR).multiply(vidQ(f.orient.toArray()));
    else taker.holder.quaternion.slerpQuaternions(Q_WAIT, takerAt.q, ease.inOut(seg(t, ...T.takerTurn)));
    // along its arm to where it will take the notes, and waits there
    const far = 1 - ease.out(seg(t, ...T.takerIn));
    taker.holder.position.copy(takerAt.p).add(takerArm.clone().multiplyScalar(0.3 * far));
    taker.holder.updateMatrixWorld(true);
    if (t > T.giverIn[0]) settleFingers(taker, notesNow(t));
  }

  function at(t) {
    // You
    const gIn = ease.out(seg(t, ...T.giverIn));
    const gBack = ease.inOut(seg(t, ...T.giverBack));
    const gOut = ease.in(seg(t, ...T.giverOut));
    if (gOut > 0) place(giver, giverBack, giverTo, gOut);
    else if (gBack > 0) place(giver, giverAt, giverBack, gBack);
    else place(giver, giverFrom, giverAt, gIn);
    setBlend(giver, Q.hold, Q.release, ease.out(seg(t, ...T.release)));
    giver.holder.visible = t > T.giverIn[0] && gOut < 1;

    // Them
    const kOut = ease.in(seg(t, ...T.takerOut));
    if (kOut > 0) {
      takerReach(T.takerClose[1]); // the closed grip, as at the hand-off
      place(taker, takerAt, takerTo, kOut);
    } else takerReach(t);
    taker.holder.visible = t > T.takerIn[0] && kOut < 1;

    // The notes stay with you until their hand has closed, then go with them.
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
    at, circle, overlaps, handHand, debug: { takerReach, W, C, taker, giver },
    duration: T.end,
    still: T.grip[1] + 0.02, // the moment that best shows the hand-off (reduced-motion still)
    hands: { taker, giver }, notes,
    layout: { noteCentre: C },
    solved: { giver: gBest, taker: tBest, poses: POSES },
  };
}
