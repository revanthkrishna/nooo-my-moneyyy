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
     circle pops in → your hand comes straight up holding the notes up → their open hand comes
     down to the top edge, curls and closes on it → your thumb lifts and you slide down off them
     → their hand lifts away with the notes → circle pops out.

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
const PALM = { joints: ['wrist', 'middle-finger-metacarpal'], r: 0.014 };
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
  giverIn: [0.05, 0.5],
  takerIn: [0.2, 0.58], // their open hand comes down, turned diagonally
  takerCurl: [0.46, 0.64], // fingers curl, thumb still open
  takerOn: [0.6, 0.76], // slides down onto the top edge, turning square
  grip: [0.74, 0.84], // and the thumb closes on it
  release: [0.84, 0.94], // your thumb lifts off
  giverBack: [0.92, 1.08], // you slide down off the notes
  giverOut: [1.06, 1.36],
  takerOut: [1.0, 1.38],
  circleOut: [1.42, 1.56],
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
  const gripLocal = (h, open, theta) => {
    const pose = fingersOpen(open);
    h.setPose(pose);
    const F = tipPads(h), Tp = thumbPad(h);
    const n = Tp.clone().sub(F).normalize();
    // up the notes: along the stack of fingertips, little finger → index (the way the thumb points)
    let z = h.at('index-finger-tip').sub(h.at('pinky-finger-tip'));
    z = z.sub(n.clone().multiplyScalar(z.dot(n))).normalize().applyAxisAngle(n, deg(theta));
    const x = new THREE.Vector3().crossVectors(n, z).normalize();
    // The notes go as deep into the hand as they can (down past the little finger at most) while
    // resting on the fingertips: nothing but the thumb may stand more than 12 mm proud of the
    // index/middle pads inside their outline. Across, they may sit either way of the fingertips.
    let bestG = null;
    for (const side of [-0.025, -0.0125, 0, 0.0125, 0.025]) {
      for (let d = 0.07; d >= -0.012; d -= 0.002) {
        const c = F.clone().add(z.clone().multiplyScalar(NOTE_W / 2 - d)).add(x.clone().multiplyScalar(side));
        const top = Math.max(0.0075, aboveFingers(h, F, n, x, z, c));
        if (top <= 0.0075 + 0.012) {
          if (!bestG || d > bestG.depth) bestG = { depth: d, side, top, c };
          break;
        }
      }
    }
    if (!bestG) bestG = { depth: -1, side: 0, top: 0.0075, c: F.clone().add(z.clone().multiplyScalar(NOTE_W / 2)) };
    const lift = n.clone().multiplyScalar(bestG.top + STACK / 2 + 0.0004);
    const P = F.clone().add(lift), centre = bestG.c.clone().add(lift);
    return { open, theta, pose, x, n, z, P, F, centre, depth: bestG.depth, side: bestG.side };
  };

  /* --- where the notes stand in the world, and so both hands ---
     out: up the notes (leaning back from you by phi, turned by yaw); N: the face towards you
     (rolled about `out` by roll). Their hand is your grip turned upside down about N, so its thumb
     is on the same face and it holds the top. */
  const worldFrame = (phi, yaw, roll) => {
    const out = new THREE.Vector3(0, Math.cos(deg(phi)), -Math.sin(deg(phi))).applyAxisAngle(UP, deg(yaw));
    const N = new THREE.Vector3(0, Math.sin(deg(phi)), Math.cos(deg(phi))).applyAxisAngle(UP, deg(yaw)).applyAxisAngle(out, deg(roll));
    const X = new THREE.Vector3().crossVectors(N, out).normalize();
    return { out, N, X };
  };
  const placeBoth = (L, W) => {
    giver.setPose(L.pose); taker.setPose(L.pose);
    giver.alignTo(L.centre, L.x, L.n, C, W.X, W.N);
    taker.alignTo(L.centre, L.x, L.n, C, W.X.clone().negate(), W.N);
  };
  function intrusion(h, W) {
    let worst = 0;
    const caps = [...FINGER_CAPSULES, PALM].map((c) => ({ a: h.world(c.joints[0]), b: h.world(c.joints[1]), r: c.r }));
    const [fa, fb] = h.forearmWorld();
    caps.push({ a: fa, b: fb, r: FOREARM_R });
    for (const c of caps) {
      for (let s = 0; s <= 6; s++) {
        const p = c.a.clone().lerp(c.b, s / 6).sub(C);
        if (!inside(p, W.X, W.out, 0)) continue;
        const d = p.dot(W.N);
        if (d > 0) worst = Math.max(worst, c.r + STACK / 2 - d); // only the thumb belongs in front
      }
    }
    return Math.max(0, worst - 0.0008);
  }
  let best = null;
  for (const open of [0, 0.2, 0.4]) for (let theta = -30; theta <= 30; theta += 10) {
    const L = gripLocal(giver, open, theta);
    for (const phi of [0, 10, 20, 30]) for (const yaw of [-10, 0, 10]) for (let roll = -30; roll <= 30; roll += 10) {
      const W = worldFrame(phi, yaw, roll);
      placeBoth(L, W);
      const score = forearmDir(giver).dot(new THREE.Vector3(0, -0.3, 1).normalize())
        + 0.6 * forearmDir(taker).dot(new THREE.Vector3(0, 1, -0.3).normalize())
        + palmDir(giver).dot(new THREE.Vector3(-1, 0, -0.6).normalize()) + 0.6 * palmDir(taker).dot(RIGHT)
        + 0.5 * W.N.dot(TO_CAMERA)
        - 20 * (intrusion(giver, W) + intrusion(taker, W)) + 6 * Math.min(L.depth, 0.05) - 0.3 * open - 0.002 * Math.abs(theta);
      if (!best || score > best.score) best = { score, open, theta, phi, yaw, roll, depth: L.depth };
    }
  }
  const L = gripLocal(giver, best.open, best.theta);
  const W = worldFrame(best.phi, best.yaw, best.roll);
  const HOLD = L.pose;

  /* --- thumb: from the captured thumb, moved just enough to press the front of the notes,
         opposite the index and middle fingertips --- */
  const thumb0 = giver.thumbAngles(captured.takerHold.quats);
  giver.setPose(HOLD);
  // move the thumb along n until its pad rests on the front face, keeping its shape
  const wantT = L.P.clone().sub(thumbPad(giver)).dot(L.n) + STACK / 2 + THUMB_R + 0.0012;
  const goal = giver.at('thumb-tip').add(L.n.clone().multiplyScalar(wantT));
  const hold = giver.solveThumb(HOLD, () => goal, { seed: thumb0, wide: true, avoid: thumbAvoid(giver, L.centre, L.n, L.x) });
  POSES.hold = hold.pose;
  giver.setPose(POSES.hold);
  const lifted = giver.at('thumb-tip').add(L.n.clone().multiplyScalar(0.014));
  POSES.release = giver.solveThumb(HOLD, () => lifted, { seed: POSES.hold.thumb, wide: true }).pose;
  POSES.reach = { quats: captured.takerReach.quats };

  const Q = { hold: poseQuats(giver, POSES.hold), release: poseQuats(giver, POSES.release), reach: poseQuats(giver, POSES.reach) };

  // Final placements at the hand-off.
  giver.setPose(POSES.hold); taker.setPose(POSES.hold);
  giver.alignTo(L.centre, L.x, L.n, C, W.X, W.N);
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  taker.alignTo(L.centre, L.x, L.n, C, W.X.clone().negate(), W.N);
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };
  const giverArm = forearmDir(giver), takerArm = forearmDir(taker);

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

  /* --- paths: straight lines --- */
  const shift = (at, d) => ({ p: at.p.clone().add(d), q: at.q.clone() });
  const giverFrom = shift(giverAt, giverArm.clone().multiplyScalar(0.34));
  // Letting go: slide straight down off the notes, then away down your arm.
  const giverBack = shift(giverAt, W.out.clone().multiplyScalar(-0.08));
  const giverTo = shift(giverBack, giverArm.clone().multiplyScalar(0.34));
  // Their hand: open and turned diagonally, a few cm above the top edge; it curls its fingers,
  // slides down onto the edge (fingers behind, thumb in front), turning square, and closes.
  const reachTurn = new THREE.Quaternion().setFromAxisAngle(takerArm, deg(-30));
  const takerReady = { p: takerAt.p.clone().add(W.out.clone().multiplyScalar(0.1)).add(W.N.clone().multiplyScalar(-0.004)), q: takerAt.q.clone().premultiply(reachTurn) };
  const takerFrom = shift(takerReady, takerArm.clone().multiplyScalar(0.3));
  const takerTo = shift(takerAt, takerArm.clone().multiplyScalar(0.32).add(new THREE.Vector3(0, 0.05, 0)));

  const place = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };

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
    const kIn = ease.out(seg(t, ...T.takerIn));
    const kOn = ease.inOut(seg(t, ...T.takerOn));
    const kGrip = ease.inOut(seg(t, ...T.grip));
    const kOut = ease.in(seg(t, ...T.takerOut));
    if (kOut > 0) place(taker, takerAt, takerTo, kOut);
    else if (kOn > 0) {
      // turns sideways first, so it is already square when the notes' edge goes in
      place(taker, takerReady, takerAt, kOn);
      taker.holder.quaternion.slerpQuaternions(takerReady.q, takerAt.q, Math.min(1, seg(t, ...T.takerOn) * 2.5));
      taker.holder.updateMatrixWorld(true);
    }
    else place(taker, takerFrom, takerReady, kIn);
    // Fingers curl in the air beyond the notes (thumb up), then only the thumb closes on them.
    const kCurl = ease.inOut(seg(t, ...T.takerCurl));
    if (kGrip > 0) setBlend(taker, Q.release, Q.hold, kGrip);
    else setBlend(taker, Q.reach, Q.release, kCurl);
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
    at, circle, overlaps, handHand,
    duration: T.end,
    still: T.grip[1] + 0.02, // the moment that best shows the hand-off (reduced-motion still)
    hands: { taker, giver }, notes,
    layout: { noteCentre: C },
    solved: { ...best, thumbMiss: hold.mm, poses: POSES },
  };
}
