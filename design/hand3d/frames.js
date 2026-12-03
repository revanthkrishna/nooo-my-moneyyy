/* Test frames for the eye-line (45°) layout: the other person's hand comes from the top,
   your hands come from the bottom. Poses were found with Hand.solveThumb() and are fixed here
   so renders are repeatable. */
import * as THREE from 'three';
import { note, slab, COLORS } from './rig.js';

export const POSES = {
  // Your right hand: pad-to-pad pinch, thumb on one face of the notes, index on the other.
  pinch: { fingers: [[-39, -49, -30, 0], [-48, -62, -40, 0], [-58, -72, -46, -3], [-64, -78, -50, -6]], thumb: [[-24, -8, 18], [-26, 23, -10], [-12, -2, 0]] },
  // Their hand: fingers straight under the notes (none pass through), thumb pressing on top.
  take: { fingers: [[-15, -3, -6, 0], [-6, -5, -3, 0], [-8, -8, -4, -2], [-12, -10, -6, -5]], thumb: [[-40, -21, -40], [-11, 5, 30], [-8, -7, 0]] },
  // Their hand, open and waiting: fingers together, slightly cupped.
  open: { fingers: [[-10, -8, -4, -2], [-8, -6, -4, 0], [-10, -8, -4, 1], [-14, -10, -6, 2]], thumb: [[10, -6, 0], [4, 0, 0], [0, 0, 0]] },
  // Your left hand around an open wallet.
  wallet: { fingers: [[-55, -55, -25, 0], [-55, -55, -25, 0], [-58, -58, -28, -3], [-62, -60, -30, -6]], thumb: [[-45, -60, -60], [30, 28, -30], [30, 60, 0]] },
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Notes held in the pinch: plane in the middle of the thumb–index gap, sticking out past the fingertips.
export function pinchNotes(g, { reach = 0.06, count = 3, out = 'forward' } = {}) {
  g.setPose(POSES.pinch);
  const pd = g.pad('index-finger-phalanx-distal', 0.55);
  const n = pd.n.clone();
  const c = pd.p.clone().add(n.clone().multiplyScalar(0.0045));
  // 'forward': notes stick out past the fingertips; 'side': out of the thumb side of the hand.
  const fwd = out === 'side' ? g.frame.across.clone().multiplyScalar(-1).add(g.frame.fwd.clone().multiplyScalar(0.3)) : g.frame.fwd.clone();
  const x = fwd.sub(n.clone().multiplyScalar(fwd.dot(n))).normalize();
  g.props.clear();
  for (let i = 0; i < count; i++) {
    const k = i - (count - 1) / 2;
    const xi = x.clone().applyAxisAngle(n, k * 0.06);
    const zi = new THREE.Vector3().crossVectors(xi, n).normalize();
    note(g.props, xi, n, zi, c.clone().add(xi.clone().multiplyScalar(reach)).add(n.clone().multiplyScalar(k * 0.0014)));
  }
  return { c: c.clone().add(x.clone().multiplyScalar(reach)), x, n };
}

// Where the taking hand holds notes (model space): on the index/middle pads, crossing the fingers.
export function takeGrip(t) {
  t.setPose(POSES.take);
  const a = t.pad('index-finger-phalanx-proximal', 0.85);
  const b = t.pad('middle-finger-phalanx-proximal', 0.85);
  const n = a.n.clone().add(b.n).normalize();
  const ct = a.p.clone().lerp(b.p, 0.35).add(n.clone().multiplyScalar(0.001));
  const across = t.frame.across.clone();
  const xa = across.sub(n.clone().multiplyScalar(across.dot(n))).normalize();
  return { ct, xa, n };
}

// Open bifold wallet in the left hand: two panels in a V, notes standing inside.
export function walletProps(w) {
  w.setPose(POSES.wallet);
  w.props.clear();
  const { fwd, back, across } = w.frame;
  const palmar = back.clone().negate();
  const P0 = w.at('middle-finger-metacarpal').lerp(w.at('middle-finger-phalanx-proximal'), 0.45).add(palmar.clone().multiplyScalar(0.016));
  const a = THREE.MathUtils.degToRad(25);
  const d1 = palmar.clone().applyAxisAngle(across, a), d2 = palmar.clone().applyAxisAngle(across, -a);
  for (const d of [d1, d2]) {
    const n = new THREE.Vector3().crossVectors(across, d).normalize();
    slab(w.props, 0.1, 0.004, 0.07, COLORS.INK, [across, n, d], P0.clone().add(d.clone().multiplyScalar(0.035)));
  }
  const nN = fwd.clone();
  let up = new THREE.Vector3().crossVectors(across, nN).normalize();
  if (up.dot(palmar) < 0) up.negate();
  for (let i = 0; i < 3; i++) {
    note(w.props, across.clone(), nN.clone(), up.clone(), P0.clone().add(up.clone().multiplyScalar(0.05 + i * 0.002)).add(nN.clone().multiplyScalar((i - 1) * 0.003)), 0.105, 0.05);
  }
  return { P0, up, nN };
}

export function buildFrame(name, S) {
  const { hands, place } = S;
  const g = hands.giver, t = hands.taker, w = hands.wallet;
  for (const h of [g, t, w]) { h.props.clear(); h.holder.visible = true; }

  if (name === 'handoff') {
    // Your wallet hand waits at the lower left.
    walletProps(w);
    place(w, { pos: [-0.13, 0, 0.11], yaw: 70, roll: 180 });
    // Your right hand holds the notes out.
    // Your right hand holds the notes out of the thumb side.
    const nf = pinchNotes(g, { reach: 0.06, count: 3, out: 'side' });
    place(g, { pos: [0.06, 0.06, 0.1], yaw: 60, roll: 70 });
    const M = g.arm.matrixWorld;
    const C = nf.c.clone().applyMatrix4(M), X = nf.x.clone().transformDirection(M), N = nf.n.clone().transformDirection(M);
    // Their hand comes from the far side and takes the far end, fingers across the notes.
    const tg = takeGrip(t);
    t.alignTo(tg.ct.clone().add(tg.xa.clone().multiplyScalar(0.012)), tg.xa.clone().negate(), tg.n,
      C.clone().add(X.clone().multiplyScalar(0.035)), X.clone().negate(), N.clone().negate());
    S.setCamera(45, 0.62, [-0.02, 0.04, 0.02]);
  }

  if (name === 'wallet') {
    t.holder.visible = false;
    const wi = walletProps(w);
    place(w, { pos: [-0.07, 0, 0.05], yaw: 0, roll: 180 });
    const M = w.arm.matrixWorld;
    const Up = wi.up.clone().transformDirection(M), Nw = wi.nN.clone().transformDirection(M);
    const top = wi.P0.clone().add(wi.up.clone().multiplyScalar(0.05)).applyMatrix4(M).add(Up.clone().multiplyScalar(0.015));
    const nf = pinchNotes(g, { reach: 0.03, count: 1 });
    const X = Up.clone().negate().applyAxisAngle(Nw, THREE.MathUtils.degToRad(45));
    g.alignTo(nf.c, nf.x, nf.n, top, X, Nw);
    S.setCamera(45, 0.55, [-0.03, 0.04, 0.03]);
  }

  if (name === 'open') {
    // Their open hand arriving from the top, your hands below.
    g.holder.visible = false;
    walletProps(w);
    place(w, { pos: [-0.1, 0, 0.11], yaw: 70, roll: 180 });
    t.setPose(POSES.open);
    place(t, { pos: [0.02, 0.03, -0.1], yaw: -80, roll: 180 });
    S.setCamera(45, 0.62, [-0.02, 0.04, 0.0]);
  }
}
