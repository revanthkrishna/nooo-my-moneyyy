/* The purchase animation, eye-line (45°) view, inside the glass corner triangle.

   Hands: the cartoon hand built in code (cartoon.js) — joints that only bend like a real hand's.
   Notes: three banknotes standing upright, facing you.

   Story (≈1.6 s):
     triangle slides in from the corner (or fades in) → their open hand comes down from the top, turned to receive, and waits →
     your hand comes straight up holding the notes at their bottom centre (thumb on the front,
     fingers curled behind) → their hand closes on the top centre the same way, finger by finger
     with the timing tracked from the reference video (IMG_6128) → your thumb lifts and you slide
     down and away → their hand lifts away with the notes → triangle slides (or fades) back out.

   Everything is a pure function of time t, so frames can be rendered in any order. */
import * as THREE from 'three';
import { CartoonHand, FINGERS, DEFAULT_SKIN, R_INDEX, R_THUMB } from './cartoon.js';

export const MINT = '#62D3A1';
export const NOTES = 3;
const NOTE_W = 0.156, NOTE_H = 0.066; // a real banknote is about 15.6 × 6.6 cm
const STACK = 0.003; // thickness of the stack
const TOL = 0.0008; // touching is fine, overlapping by more than this is not

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = {
  out: (x) => 1 - Math.pow(1 - x, 3),
  in: (x) => x * x * x,
  inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  back: (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
};

// Timings in seconds.
export const T = {
  bgIn: [0, 0.22], // the glass triangle slides in from the corner, or fades in (src/animation.js backgroundAt)
  takerIn: [0.05, 0.45], // their open hand comes down first and waits, turned about 45°
  giverIn: [0.22, 0.6], // your hand brings the notes up to it
  takerClose: [0.52, 0.94], // it rotates and closes on the notes together, smoothly
  grip: [0.86, 0.94], // the notes are theirs once it has closed
  release: [0.94, 1.16], // your thumb lifts off and your fingers relax open…
  giverOut: [0.95, 1.38], // …while your hand draws back down the notes' line and away, in one motion
  takerOut: [1.02, 1.4], // they pull back with the notes
  bgOut: [1.42, 1.58], // …and back out the same way
  end: 1.6,
};

// Asking for it (the extension's version, see ask() below), in seconds.
export const ASK = {
  arrive: [0, 0.6], // the triangle and their hand come in as in T; then they wait
  giverPeek: [0.2, 0.6], // meanwhile your hand rises, but only far enough to peek in
  peek: 0.62, // how far along its way in it stops (0 out of sight … 1 at the hand-off)
  beckon: 1.1, // one "gimme": their fingers curl in twice
  every: 3, // and again every few seconds while they wait
};

// Poses (degrees; cartoon.js clamps every joint to its limits).
// Holding grip as in IMG_6135 at 14 s: the index goes forward, then hooks down at its middle joint,
// the other fingers curled under it; the thumb lies along the index on top.
const HOLD_FINGERS = { index: { mcp: 30, pip: 82 }, middle: { mcp: 32, pip: 80 }, ring: { mcp: 36, pip: 80 }, pinky: { mcp: 40, pip: 80 } };
const OPEN = {
  // fingers close together, spread a little and evenly (with the knuckle fan: −4°, −1.3°, 1.3°, 4°)
  index: { mcp: 5, pip: 6, spread: 1 }, middle: { mcp: 6, pip: 7, spread: 0.5 }, ring: { mcp: 7, pip: 8, spread: -1 }, pinky: { mcp: 8, pip: 9, spread: -3 },
  thumb: { cmcAbd: 32, cmcFlex: 4, mcp: 6, ip: 8 },
};
// "Gimme": the fingers curl in towards the palm (spread as when open)
const BECKON = {
  index: { mcp: 50, pip: 75, spread: 1 }, middle: { mcp: 52, pip: 78, spread: 0.5 }, ring: { mcp: 54, pip: 78, spread: -1 }, pinky: { mcp: 56, pip: 78, spread: -3 },
};
// Small living movements on top of the poses (none of them runs while the hands just wait):
const bump = (x) => Math.sin(Math.PI * clamp01(x)) ** 2; // 0 → 1 → 0, starting and stopping gently
const LIFE = {
  settle: [0.3, 0.52], // arriving, their hand sinks a touch too far and comes back…
  sink: 0.007, // (metres)
  trail: 13, swing: 5, // …while its fingers trail behind, then swing a little past open (degrees)
  peekSettle: [0.4, 0.6], // your hand does the same as it peeks in
  meet: [0.84, 1.05], dip: 0.0045, // as their grip lands, both hands and the notes give a little
  tug: 0.006, // each "gimme" curl pulls the hand up a touch
};
// Getting ready for the notes as they come near: fingers a little wider open, thumb out of the way.
const readyFor = (p, r) => {
  const out = {};
  for (const f of FINGERS) out[f] = { ...p[f], mcp: p[f].mcp - 7 * r, pip: p[f].pip - 5 * r };
  out.thumb = { ...p.thumb, cmcAbd: p.thumb.cmcAbd + 4 * r, ip: p.thumb.ip - 6 * r };
  return out;
};
export const POSES = {};
// The palm as three capsules (hand space), for collision checks.
const PALM_CAPS = [-0.024, 0, 0.024].map((x) => ({ finger: 'palm', a: new THREE.Vector3(x * 0.8, 0.012, 0), b: new THREE.Vector3(x, 0.07, 0), ra: 0.014, rb: 0.014 }));

const mixPose = (a, b, k, perFinger = null) => {
  const out = {};
  for (const f of [...FINGERS, 'thumb']) {
    const A = a[f] || {}, B = b[f] || {}, kk = perFinger ? perFinger[f] : k;
    out[f] = {};
    for (const key of new Set([...Object.keys(A), ...Object.keys(B)])) out[f][key] = lerp(A[key] || 0, B[key] || 0, kk);
  }
  return out;
};

// A sampled curve (u → value) read with linear interpolation; made non-decreasing and rescaled to
// run exactly from 0 (open) to 1 (closed), so every finger starts the same.
const curveFn = (us, vs) => {
  const m = []; let best = -Infinity;
  for (const v of vs) { best = Math.max(best, v); m.push(best); }
  const lo = m[0], hi = m[m.length - 1] - lo || 1;
  for (let i = 0; i < m.length; i++) m[i] = (m[i] - lo) / hi;
  return (u) => {
    if (u <= us[0]) return m[0];
    for (let i = 1; i < us.length; i++) if (u <= us[i]) return lerp(m[i - 1], m[i], (u - us[i - 1]) / (us[i] - us[i - 1]));
    return m[m.length - 1];
  };
};

// Banknote look: a printed face on a thin card. Greens from the user's reference note icon
// (#c8e279 lime, #75bd68 green), set a little lighter here so they come out matching it under the
// studio's light.
export const NOTE_COLOURS = { paper: '#dbf285', print: '#83cd74' };
function noteTexture() {
  const c = document.createElement('canvas');
  c.width = 624; c.height = 264;
  const g = c.getContext('2d');
  const { paper, print } = NOTE_COLOURS;
  g.fillStyle = paper; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = print; g.lineWidth = 10; g.strokeRect(18, 18, c.width - 36, c.height - 36);
  const OVAL = { rx: 70, ry: 86 };
  g.fillStyle = print; g.beginPath(); g.ellipse(c.width / 2, c.height / 2, OVAL.rx, OVAL.ry, 0, 0, Math.PI * 2); g.fill();
  // the $ fills 75% of the oval's height, centred on its actual ink (measured, not guessed)
  const FONT = (px) => `bold ${px}px -apple-system, Helvetica, sans-serif`;
  g.font = FONT(100);
  const m100 = g.measureText('$');
  const px = 100 * (0.75 * 2 * OVAL.ry) / (m100.actualBoundingBoxAscent + m100.actualBoundingBoxDescent);
  g.font = FONT(px); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const m = g.measureText('$');
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  g.fillStyle = paper;
  g.fillText('$', c.width / 2 - inkW / 2 + m.actualBoundingBoxLeft, c.height / 2 - inkH / 2 + m.actualBoundingBoxAscent);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/* createAnim(scene, { skin }): skin = a tone name from SKIN_TONES in cartoon.js (both hands). */
export async function createAnim(scene, { skin = DEFAULT_SKIN, captured = null } = {}) {
  captured = captured || await (await fetch(new URL('./captured-poses.json', import.meta.url))).json();
  const giver = new CartoonHand({ skin });
  const taker = new CartoonHand({ skin });
  scene.add(giver.holder, taker.holder);

  // The notes stand upright at C, leaning back 25°, facing you.
  const C = new THREE.Vector3(0, 0.08, 0);
  const PHI = THREE.MathUtils.degToRad(25);
  const W = {
    out: new THREE.Vector3(0, Math.cos(PHI), -Math.sin(PHI)), // up the notes
    N: new THREE.Vector3(0, Math.sin(PHI), Math.cos(PHI)), // their face, towards you
  };
  W.X = new THREE.Vector3().crossVectors(W.N, W.out).normalize();

  /* --- the holding grip (hand space): fingers curled, the thumb pad pressing the notes onto the
         side of the index finger's middle segment --- */
  giver.setPose({ ...HOLD_FINGERS, thumb: { cmcFlex: 10, cmcAbd: 15, mcp: 10, ip: 12 } }, { surface: false });
  const thumbGoal = giver.at(giver.joints.index.pip).lerp(giver.at(giver.joints.index.dip), 0.15)
    .add(giver.radial('index').multiplyScalar(R_INDEX + STACK + 0.0012 + R_THUMB));
  // the thumb points straight along the hand, wrist → fingers (IMG_6135 at 14 s)
  // (measured on the face of the notes: thumb parallel to the forearm's line as seen there)
  const thumbAlong = () => {
    const d = giver.at(giver.joints.thumb.tip).sub(giver.at(giver.joints.thumb.mcp)).normalize();
    const ixp = giver.at(giver.joints.index.pip).lerp(giver.at(giver.joints.index.dip), 0.15);
    let n = giver.thumbPad().sub(ixp);
    n = n.sub(d.clone().multiplyScalar(n.dot(d))).normalize();
    const Y = new THREE.Vector3(0, 1, 0);
    const yp = Y.sub(n.clone().multiplyScalar(Y.dot(n))).normalize();
    return 0.12 * (1 - d.dot(yp));
  };
  const solved = giver.solveThumb(() => thumbGoal, { avoid: thumbAlong });
  POSES.hold = solved.pose;
  giver.setPose(POSES.hold, { surface: false });
  const tp = giver.thumbPad();
  const ix = giver.at(giver.joints.index.pip).lerp(giver.at(giver.joints.index.dip), 0.15);
  // out of the notes, towards the thumb — square to the thumb from its middle joint to the tip, so
  // the whole thumb lies along the front of the notes
  const thumbDir = giver.at(giver.joints.thumb.tip).sub(giver.at(giver.joints.thumb.mcp)).normalize();
  let gn = tp.clone().sub(ix);
  gn = gn.sub(thumbDir.clone().multiplyScalar(gn.dot(thumbDir))).normalize();
  // The notes' back face rests on whichever finger parts near the grip stick out furthest…
  let back = R_INDEX;
  for (const c of [...giver.capsules(), ...PALM_CAPS]) {
    if (c.finger === 'thumb') continue;
    for (let s = 0; s <= 6; s++) {
      const p = c.a.clone().lerp(c.b, s / 6);
      if (p.distanceTo(ix) > (c.finger === 'palm' ? 0.07 : 0.04)) continue;
      back = Math.max(back, p.sub(ix).dot(gn) + Math.max(c.ra, c.rb));
    }
  }
  const contact = ix.clone().add(gn.clone().multiplyScalar(back + STACK / 2 + 0.0003)); // on the notes' middle plane
  // …and the thumb is re-seated (within its limits) so its pad rests on the front face.
  const seat = contact.clone().add(gn.clone().multiplyScalar(STACK / 2 + R_THUMB + 0.0006));
  const thumbOn = tp.clone().add(gn.clone().multiplyScalar(seat.clone().sub(tp).dot(gn)));
  const thumbClear = () => { // every thumb segment near the grip stays in front of the notes
    let pen = 0;
    for (const c of giver.capsules()) {
      if (c.finger !== 'thumb' || c.seg === 0) continue;
      for (let s = 0; s <= 6; s++) {
        const p = c.a.clone().lerp(c.b, s / 6);
        if (p.distanceTo(contact) > 0.05) continue;
        pen += Math.max(0, STACK / 2 + Math.max(c.ra, c.rb) + 0.0004 - p.sub(contact).dot(gn)) * 3;
      }
    }
    return pen;
  };
  POSES.hold = giver.solveThumb(() => thumbOn, { start: POSES.hold.thumb, avoid: () => thumbClear() + thumbAlong() }).pose;
  giver.setPose(POSES.hold, { surface: false });
  // then only its last joint bends, until the tip presses on the notes
  const tipOff = () => { const c = giver.capsules().find((q) => q.finger === 'thumb' && q.seg === 2); return c.b.sub(contact).dot(gn) - STACK / 2 - c.rb; };
  for (let i = 0; i < 40 && tipOff() > 0.0011; i++) { POSES.hold.thumb.ip += 0.5; giver.setPose(POSES.hold, { surface: false }); }
  const gap = giver.thumbPad().sub(contact).dot(gn) * 2 - R_THUMB * 2; // ≈ notes' thickness
  POSES.release = mixPose(POSES.hold, OPEN, 0.85);
  POSES.release.thumb = { ...POSES.hold.thumb, cmcAbd: POSES.hold.thumb.cmcAbd + 16, cmcFlex: POSES.hold.thumb.cmcFlex - 8 };
  // Release: the thumb lifts off and the fingers relax open as you let go.

  /* --- placing a hand so its grip point lands on K, thumb towards you, the notes running out of
         the hand along `dir` (turned by beta about the notes' normal) --- */
  const handCaps = (h) => {
    const m = h.root.matrixWorld;
    const caps = h.capsules().map((c) => ({ ...c, a: c.a.clone().applyMatrix4(m), b: c.b.clone().applyMatrix4(m), r: Math.max(c.ra, c.rb) })); // (segments share joint points)
    // palm and wrist
    for (const c of PALM_CAPS) caps.push({ finger: 'palm', a: c.a.clone().applyMatrix4(m), b: c.b.clone().applyMatrix4(m), r: c.ra });
    const fm = h.forearm.matrixWorld;
    caps.push({ finger: 'arm', a: new THREE.Vector3(0, -0.01, 0).applyMatrix4(fm), b: new THREE.Vector3(0, -0.2, 0).applyMatrix4(fm), r: 0.036 });
    return caps;
  };
  const place = (h, beta, K, dirSign) => {
    let u = contact.clone().normalize(); // in hand space: from the wrist out through the grip
    u = u.sub(gn.clone().multiplyScalar(u.dot(gn))).normalize().applyAxisAngle(gn, THREE.MathUtils.degToRad(beta));
    const x = new THREE.Vector3().crossVectors(gn, u).normalize();
    const Uw = W.out.clone().multiplyScalar(dirSign), Xw = new THREE.Vector3().crossVectors(W.N, Uw).normalize();
    const R = new THREE.Matrix4().makeBasis(Xw, W.N, Uw).multiply(new THREE.Matrix4().makeBasis(x, gn, u).invert());
    h.holder.quaternion.setFromRotationMatrix(R);
    h.holder.position.copy(K).sub(contact.clone().applyQuaternion(h.holder.quaternion));
    h.holder.updateMatrixWorld(true);
  };
  // How far anything passes through the notes (frame nw): fingers/palm/arm belong behind, thumb in front.
  const intrusion = (h, nw, skip = null) => {
    let worst = 0, part = null;
    for (const c of handCaps(h)) {
      if (skip && skip(c)) continue;
      for (let s = 0; s <= 6; s++) {
        const p = c.a.clone().lerp(c.b, s / 6).sub(nw.c);
        if (Math.abs(p.dot(nw.X)) > NOTE_H / 2 + c.r || Math.abs(p.dot(nw.out)) > NOTE_W / 2 + c.r) continue;
        const d = p.dot(nw.N);
        const pen = c.finger === 'thumb' ? (c.seg === 0 ? 0 : STACK / 2 + c.r - d) : d + STACK / 2 + c.r;
        if (pen > worst) { worst = pen; part = `${c.finger}${c.seg ?? ''}`; }
      }
    }
    return { mm: Math.max(0, worst - TOL) * 1000, part };
  };
  const NW0 = { c: C, N: W.N, X: W.X, out: W.out };
  const handOff = (h, below) => { // keep the hand's body off the notes' face
    const palm = new THREE.Vector3(0, 0.045, 0).applyMatrix4(h.root.matrixWorld).sub(C);
    const along = palm.dot(W.out) * (below ? -1 : 1);
    return 8 * Math.max(0, NOTE_W / 2 - along);
  };
  const armDir = (h) => h.armDir();
  const wristAt = (h) => new THREE.Vector3().setFromMatrixPosition(h.forearm.matrixWorld);
  const thumbDirW = (h) => h.at(h.joints.thumb.tip).sub(h.at(h.joints.thumb.mcp)).transformDirection(h.root.matrixWorld).normalize();
  const setRoll = () => {};
  /* Everything on one vertical line (on screen): the wrist stays straight (hand and forearm one
     line); the hand turns about the notes' face until the forearm is vertical, which also puts the
     thumb — pointing along the hand — straight along the notes. */
  const turnHand = (h, K, dirSign, armWant, below) => {
    const up = W.out.clone().multiplyScalar(dirSign);
    h.setWrist(0, 0);
    const score = () => {
      const a = armDir(h);
      if (a.dot(armWant) <= 0) return -Infinity;
      return -40 * Math.abs(a.x) + thumbDirW(h).dot(up) + 0.5 * a.dot(armWant) - 0.3 * intrusion(h, NW0).mm - handOff(h, below);
    };
    let best = null;
    for (let beta = -180; beta < 180; beta += 1) {
      place(h, beta, K, dirSign);
      const sc = score();
      if (!best || sc > best.score) best = { beta, score: sc };
    }
    for (let beta = best.beta - 1; beta <= best.beta + 1; beta += 0.1) {
      place(h, beta, K, dirSign);
      const sc = score();
      if (sc > best.score) { best.score = sc; best.beta = beta; }
    }
    place(h, best.beta, K, dirSign);
    best.thumbLean = +thumbDirW(h).x.toFixed(4);
    best.thumbUp = +thumbDirW(h).dot(up).toFixed(3);
    best.armLean = +armDir(h).x.toFixed(4);
    best.wristOffMm = +((wristAt(h).x - C.x) * 1000).toFixed(1);
    best.intrusion = intrusion(h, NW0);
    return best;
  };

  // You hold near the bottom centre (grip point 2.7 cm in from the edge); they hold near the top centre.
  const K_G = C.clone().sub(W.out.clone().multiplyScalar(NOTE_W / 2 - 0.027));
  const K_T = C.clone().add(W.out.clone().multiplyScalar(NOTE_W / 2 - 0.027));
  const GIVER_ARM = new THREE.Vector3(0, -0.5, 1).normalize(), TAKER_ARM = new THREE.Vector3(0, 0.6, -0.8).normalize();
  giver.setPose(POSES.hold, { surface: false });
  taker.setPose(POSES.hold, { surface: false });
  const gBest = turnHand(giver, K_G, 1, GIVER_ARM, true);
  const giverAt = { p: giver.holder.position.clone(), q: giver.holder.quaternion.clone() };
  const giverArm = armDir(giver);
  const tBest = turnHand(taker, K_T, -1, TAKER_ARM, false);
  const takerAt = { p: taker.holder.position.clone(), q: taker.holder.quaternion.clone() };
  const takerArm = armDir(taker);
  const takerPivot = wristAt(taker);
  // Turning the hand about its own forearm (as a wrist does), by `ang` degrees.
  const aboutArm = (at, ang, lift = 0) => {
    const R = new THREE.Quaternion().setFromAxisAngle(takerArm, THREE.MathUtils.degToRad(ang));
    return { p: at.p.clone().sub(takerPivot).applyQuaternion(R).add(takerPivot).add(W.out.clone().multiplyScalar(lift)), q: at.q.clone().premultiply(R) };
  };
  // Waiting: as open as it can be with the notes coming in between thumb and fingers, turned about
  // the arm (diagonal, ready to receive) — and already as far out as the grasp, so it doesn't have to
  // reach further once the notes arrive (only higher if the incoming notes would hit it).
  let wBest = null;
  // Before it grasps, the hand is turned open about its forearm so you can see into the palm.
  const TO_CAMERA = new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2);
  const palmFacing = (h) => new THREE.Vector3(0, 0, -1).transformDirection(h.root.matrixWorld).dot(TO_CAMERA);
  // The thumb waits out beside the index finger (not across the palm towards the middle finger),
  // already stretched out sideways as it will be in the grip, so closing only bends it in onto the
  // notes — it never has to swing out round them and come back. It may wait a little further out
  // still (thumbOut) to let the notes in.
  const WAIT_THUMB = { cmcFlex: -26, cmcAbd: 30, mcp: 6, ip: 8 };
  const waitPose = (open, thumbOut) => {
    const p = mixPose(OPEN, POSES.hold, open);
    p.thumb = { ...WAIT_THUMB, cmcAbd: WAIT_THUMB.cmcAbd + thumbOut };
    return p;
  };
  // where the notes pass on their way in: up your arm's line as your hand brings them (and, to be
  // safe, straight up their own line)
  const SWEEP = [0.1, 0.07, 0.05, 0.035, 0.02, 0.01, 0].flatMap((d) => [
    C.clone().add(giverArm.clone().multiplyScalar(d)), C.clone().add(W.out.clone().multiplyScalar(-d))]);
  for (const lift of [0.01, 0.02, 0.03, 0.04, 0.055, 0.07]) for (const open of [0]) for (const thumbOut of [0, 10, 20, 30]) for (const ang of [-55, -50, -45, -40, -35, 35, 40, 45, 50, 55]) {
    const a = aboutArm(takerAt, ang, lift);
    taker.holder.position.copy(a.p);
    taker.holder.quaternion.copy(a.q);
    taker.holder.updateMatrixWorld(true);
    taker.setPose(waitPose(open, thumbOut), { surface: false });
    // the notes sweep up into it: check them all along the way, and in place
    let hit = 0;
    for (const c of SWEEP) hit = Math.max(hit, intrusion(taker, { ...NW0, c }).mm);
    const show = palmFacing(taker);
    const score = -10 * hit + 2 * show - 0.03 * Math.abs(Math.abs(ang) - 45) - 5 * lift - 0.004 * thumbOut; // about 45° (IMG_6136)
    if (!wBest || score > wBest.score) wBest = { lift, open, thumbOut, ang, hit, show: +show.toFixed(2), score };
  }
  const takerWait = aboutArm(takerAt, wBest.ang, wBest.lift);
  const WAIT = waitPose(wBest.open, wBest.thumbOut);
  let lastLift = 0; // how far the thumb had to swing out round the notes at the last takerPoseAt (checks)

  /* --- notes: three printed cards in a stack, built at the hand-off --- */
  const notes = new THREE.Group();
  notes.matrixAutoUpdate = false;
  scene.add(notes);
  const tex = noteTexture();
  const face = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.75, sheen: 0.3, sheenColor: 0xffffff });
  const edge = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(NOTE_COLOURS.print), roughness: 0.8 });
  for (let i = 0; i < NOTES; i++) {
    const k = i - (NOTES - 1) / 2;
    const m = new THREE.Mesh(new THREE.BoxGeometry(NOTE_W, NOTE_H, STACK / NOTES), [edge, edge, edge, edge, face, face]);
    m.castShadow = m.receiveShadow = true;
    m.userData.look = 'note';
    const basis = new THREE.Matrix4().makeBasis(W.out.clone().applyAxisAngle(W.N, k * 0.02), W.X.clone().applyAxisAngle(W.N, k * 0.02), W.N);
    m.quaternion.setFromRotationMatrix(basis);
    m.position.copy(C).add(W.N.clone().multiplyScalar(k * (STACK / NOTES)));
    notes.add(m);
  }
  const inv = (at) => new THREE.Matrix4().compose(at.p, at.q, new THREE.Vector3(1, 1, 1)).invert();
  const notesInGiver = inv(giverAt), notesInTaker = inv(takerAt);
  const notesFrame = () => {
    notes.updateMatrixWorld(true);
    const R = new THREE.Matrix3().setFromMatrix4(notes.matrixWorld);
    return { c: C.clone().applyMatrix4(notes.matrixWorld), N: W.N.clone().applyMatrix3(R).normalize(), X: W.X.clone().applyMatrix3(R).normalize(), out: W.out.clone().applyMatrix3(R).normalize() };
  };

  /* --- their closing: each finger follows the tracked timing; a finger that would touch the notes
         stops there (eased back towards open only as far as needed) --- */
  const cv = captured.takerCloseCurve;
  // all four fingers close on the average tracked curve, the little finger a touch first
  const mean = cv.u.map((_, i) => FINGERS.reduce((a, f) => a + cv[f][i], 0) / FINGERS.length);
  const meanCurve = curveFn(cv.u, mean);
  const LEAD = { pinky: 0.06, ring: 0.04, middle: 0.02, index: 0 };
  // the fingers bend while the hand rotates: the tracked curve blended with a smooth even close
  const curve = Object.fromEntries(FINGERS.map((f) => [f, (u) => { const v = Math.min(1, u + LEAD[f] * (1 - u)); return 0.5 * meanCurve(v) + 0.5 * ease.inOut(v); }]));
  // ready: 0 waiting … 1 opened up for the notes
  const takerPoseAt = (u, nw, ready = 0) => {
    const from = readyFor(WAIT, ready);
    const k = Object.fromEntries(FINGERS.map((f) => [f, curve[f](u)]));
    k.thumb = ease.inOut(seg(u, 0.35, 1)); // the thumb comes in a little later
    const want = { ...k };
    const pose = () => mixPose(from, POSES.hold, 0, k);
    taker.setPose(pose(), { surface: false });
    if (!nw) return pose();
    // A finger that would pass through the notes takes the nearest clear position — curling on past
    // the edge if that is nearer (as a real finger wraps round), otherwise staying more open.
    // (Not the thumb: jumping between those would make it leap; it swings out instead, below.)
    for (const f of FINGERS) {
      const only = (c) => c.finger !== f;
      if (intrusion(taker, nw, only).mm <= 0) continue;
      let bestK = null;
      for (let kk = 0; kk <= 1.0001; kk += 0.01) {
        k[f] = kk;
        taker.setPose(pose(), { surface: false });
        if (intrusion(taker, nw, only).mm > 0) continue;
        const cost = Math.abs(kk - want[f]) * (kk >= want[f] ? 0.7 : 1); // prefer curling on
        if (bestK === null || cost < bestK.cost) bestK = { kk, cost };
      }
      k[f] = bestK ? bestK.kk : 0;
      taker.setPose(pose(), { surface: false });
    }
    // If the thumb is still in the notes' way (the hand turning to close), it swings outwards just
    // enough to clear them first, as a real thumb does.
    const only = (c) => c.finger !== 'thumb';
    let out = pose();
    lastLift = 0;
    if (intrusion(taker, nw, only).mm > 0) {
      const lifted = (l) => { const p = pose(); p.thumb = { ...p.thumb, cmcAbd: (p.thumb.cmcAbd || 0) + 35 * l, cmcFlex: (p.thumb.cmcFlex || 0) - 15 * l }; return p; };
      let lo = 0, hi = 1;
      taker.setPose(lifted(1), { surface: false });
      if (intrusion(taker, nw, only).mm <= 0) {
        for (let i = 0; i < 7; i++) {
          const mid = (lo + hi) / 2;
          taker.setPose(lifted(mid), { surface: false });
          if (intrusion(taker, nw, only).mm > 0) lo = mid; else hi = mid;
        }
      }
      out = lifted(hi); lastLift = hi;
      taker.setPose(out, { surface: false });
    }
    return out;
  };

  const placeAt = (h, a, b, k) => {
    h.holder.position.lerpVectors(a.p, b.p, k);
    h.holder.quaternion.slerpQuaternions(a.q, b.q, k);
    h.holder.updateMatrixWorld(true);
  };
  const shift = (at, d) => ({ p: at.p.clone().add(d), q: at.q.clone() });
  const giverFrom = shift(giverAt, giverArm.clone().multiplyScalar(0.32));
  const giverTo = shift(giverAt, W.out.clone().multiplyScalar(-0.4)); // straight down the notes' line
  const takerFrom = shift(takerWait, takerArm.clone().multiplyScalar(0.32));
  const takerTo = shift(takerAt, takerArm.clone().multiplyScalar(0.32).add(new THREE.Vector3(0, 0.05, 0)));

  // Their fingers as the hand arrives: trailing behind, then swinging just past open, then still.
  const arriving = (pose, t) => {
    const bend = LIFE.trail * (1 - ease.inOut(seg(t, 0.12, 0.42))) - LIFE.swing * bump(seg(t, 0.36, LIFE.settle[1]));
    if (Math.abs(bend) < 1e-6) return pose;
    const out = { ...pose };
    FINGERS.forEach((f) => { out[f] = { ...pose[f], mcp: pose[f].mcp + bend, pip: pose[f].pip + Math.max(0, bend) * 1.2 }; });
    return out;
  };
  const nudge = (h, dir, d) => { if (d) { h.holder.position.addScaledVector(dir, d); h.holder.updateMatrixWorld(true); } };

  function at(t, { surface = true } = {}) {
    // You
    const gIn = ease.out(seg(t, ...T.giverIn));
    // drawing back starts with the fingers opening — already moving from the first frame — and
    // gathers speed on the way out
    const xo = seg(t, ...T.giverOut);
    const gOut = xo * (0.4 + 0.6 * xo);
    if (gOut > 0) placeAt(giver, giverAt, giverTo, gOut);
    else placeAt(giver, giverFrom, giverAt, gIn);
    const dip = -LIFE.dip * bump(seg(t, ...LIFE.meet)); // both hands and the notes together
    nudge(giver, W.out, dip);
    // the fingers open over the release, alongside the drawing back (not all at once first)
    const gPose = mixPose(POSES.hold, POSES.release, 1 - (1 - seg(t, ...T.release)) ** 2);
    giver.holder.visible = t > T.giverIn[0] && gOut < 1;

    // The notes: with you until their hand has closed, then with them.
    const holder = t < T.grip[1] ? giver : taker;

    // Them
    const kIn = ease.out(seg(t, ...T.takerIn));
    const kOut = ease.in(seg(t, ...T.takerOut));
    const u = seg(t, ...T.takerClose);
    if (kOut > 0) placeAt(taker, takerAt, takerTo, kOut);
    else if (t >= T.takerClose[0]) {
      // as it grasps, the wrist turns the hand from open (palm showing) into the grip
      const k = ease.inOut(seg(u, 0, 0.9)); // it rotates while the fingers bend (IMG_6136)
      const down = ease.inOut(seg(u, 0.2, 0.95)); // and settles down onto the notes as it grips
      const at_ = aboutArm(takerAt, wBest.ang * (1 - k), wBest.lift * (1 - down));
      taker.holder.position.copy(at_.p); taker.holder.quaternion.copy(at_.q); taker.holder.updateMatrixWorld(true);
    }
    else placeAt(taker, takerFrom, takerWait, kIn);
    nudge(taker, W.out, dip);
    nudge(taker, takerArm, -LIFE.sink * bump(seg(t, ...LIFE.settle)));
    taker.holder.visible = t > T.takerIn[0] && kOut < 1;

    // notes position now (needed for the fingers to stop on them)
    const carrier = holder === giver ? giver : taker;
    carrier.holder.updateMatrixWorld(true);
    notes.matrix.copy(carrier.holder.matrixWorld).multiply(holder === giver ? notesInGiver : notesInTaker);
    notes.matrixWorldNeedsUpdate = true;
    notes.visible = carrier.holder.visible;
    const nw = notesFrame();

    const ready = t < G0 ? ease.inOut(seg(t, 0.36, G0)) : 1;
    const tPose = arriving(takerPoseAt(kOut > 0 ? 1 : u, t > T.giverIn[0] ? nw : null, ready), t);
    giver.setPose(gPose, { surface });
    taker.setPose(tPose, { surface });
  }

  /* --- asking for it (the extension's version): their hand comes in and waits, and now and then
         asks for the money with a "gimme" curl of its fingers; yours peeks in at the bottom with the
         notes and only comes up when you drag it. Once it reaches the point where their hand starts
         closing (T.takerClose[0]), the hand-off plays on from there exactly as in at(t). ---
     ask({ t, give, beckon }): t = time in the arrival (0 … ASK.arrive[1]; their hand as in at(t),
     yours rising to peek in); give = how far you have dragged it up (0 peeking … 1 at the hand-off);
     beckon = how far through one "gimme" (0 … 1). */
  const G0 = T.takerClose[0];
  const giverK0 = ease.out(seg(G0, ...T.giverIn)); // how far along its way in your hand is at G0
  // how far the fingers are curled, 0 open … 1 curled, all four together: they open a hair first,
  // then curl twice, the second time a little softer
  const beckonCurl = (b) => {
    const x = clamp01((b - 0.07) / 0.93);
    return Math.sin(2 * Math.PI * x) ** 2 * (1 - 0.2 * ease.inOut(seg(x, 0.3, 0.7))) - 0.1 * bump(b / 0.26);
  };
  function ask({ t = ASK.arrive[1], give = 0, beckon = 0 } = {}, { surface = true } = {}) {
    const curl = beckonCurl(beckon);
    placeAt(taker, takerFrom, takerWait, ease.out(seg(t, ...T.takerIn)));
    nudge(taker, takerArm, LIFE.tug * curl - LIFE.sink * bump(seg(t, ...LIFE.settle)));
    taker.holder.visible = t > T.takerIn[0];
    const gK = lerp(ASK.peek * ease.out(seg(t, ...ASK.giverPeek)), giverK0, give);
    placeAt(giver, giverFrom, giverAt, gK + 0.018 * bump(seg(t, ...LIFE.peekSettle)));
    giver.holder.visible = gK > 0;
    notes.matrix.copy(giver.holder.matrixWorld).multiply(notesInGiver);
    notes.matrixWorldNeedsUpdate = true;
    notes.visible = giver.holder.visible;
    const tPose = arriving(takerPoseAt(0, giver.holder.visible ? notesFrame() : null, ease.inOut(seg(give, 0.3, 0.9))), t);
    giver.setPose(POSES.hold, { surface });
    if (curl) {
      const k = Object.fromEntries(FINGERS.map((f) => [f, curl])), p = mixPose(tPose, BECKON, 0, { ...k, thumb: 0 });
      p.thumb.mcp += 5 * curl; p.thumb.ip += 8 * curl; // the thumb goes along a little
      taker.setPose(p, { surface });
    } else taker.setPose(tPose, { surface });
  }

  /* --- checks ---
     overlaps(t): any part of either hand passing through the notes (more than 0.8 mm).
     handHand(t): the two hands passing through each other. */
  function overlaps(t) {
    at(t, { surface: false });
    if (!notes.visible) return [];
    const nw = notesFrame(), out = [];
    for (const [name, h] of [['giver', giver], ['taker', taker]]) {
      if (!h.holder.visible) continue;
      const r = intrusion(h, nw);
      if (r.mm > 0) out.push({ hand: name, part: r.part, mm: +r.mm.toFixed(1) });
    }
    return out;
  }
  const segDist = (p1, q1, p2, q2) => {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    let s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
    let tt = (b * s + f) / e;
    if (tt < 0) { tt = 0; s = clamp01(-c / a); } else if (tt > 1) { tt = 1; s = clamp01((b - c) / a); }
    return p1.clone().add(d1.multiplyScalar(s)).distanceTo(p2.clone().add(d2.multiplyScalar(tt)));
  };
  function handHand(t) {
    at(t, { surface: false });
    if (!taker.holder.visible || !giver.holder.visible) return null;
    let worst = null;
    for (const a of handCaps(taker)) for (const b of handCaps(giver)) {
      const pen = a.r + b.r - segDist(a.a, a.b, b.a, b.b) - TOL;
      if (pen > 0 && (!worst || pen * 1000 > worst.mm)) worst = { taker: a.finger, giver: b.finger, mm: +(pen * 1000).toFixed(1) };
    }
    return worst;
  }

  return {
    at, ask, overlaps, handHand, giveFrom: G0, debug: { intrusion, handCaps, notesFrame, lift: () => lastLift, wait: () => WAIT },
    duration: T.end,
    bg: { in: T.bgIn, out: T.bgOut },
    still: T.grip[1] + 0.02,
    hands: { giver, taker }, notes,
    layout: { noteCentre: C },
    solved: { thumbMiss: solved.mm, gap: +(gap * 1000).toFixed(1), giver: gBest, taker: tBest, wait: wBest, poses: POSES },
  };
}
