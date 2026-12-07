/* A posable 3D hand: loads a WebXR hand model, chains its joints, and exposes
   pose-by-angles plus a placement frame that is the same for left and right hands.

   Placement frame (the hand's `holder` group, before you move it):
     fingers point +X, back of the hand faces +Y (up), so it lies flat, palm down.
   Pose angles are degrees:
     fingers: [[proximal, middle, tip, spread] x4]  index → pinky (negative = curl into the palm,
              positive spread = away from the middle finger)
     thumb:   [[x,y,z] metacarpal, [x,y,z] proximal, [x,y,z] tip]  (solved, not hand-tuned) */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const SEG = ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal'];
const THUMB = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal'];
const deg = THREE.MathUtils.degToRad;

export const COLORS = { INK: 0x161616, PAPER: 0xFFFDF7, NOTE: 0xE4F5EA, MINT: 0x62D3A1 };

let ramp;
export function toonRamp() {
  if (ramp) return ramp;
  ramp = new THREE.DataTexture(new Uint8Array([214, 214, 214, 255, 255, 255, 255, 255]), 2, 1);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;
  return ramp;
}
export const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap: toonRamp() });

const loader = new GLTFLoader();
const cache = {};

export async function loadHand(side = 'right', base = '../../assets/hands/') {
  cache[side] = cache[side] || loader.loadAsync(`${base}${side}.glb`);
  const gltf = await cache[side];
  // Each hand needs its own copy of the skinned mesh and skeleton.
  const { clone } = await import('three/addons/utils/SkeletonUtils.js');
  return new Hand(clone(gltf.scene), side);
}

export class Hand {
  constructor(root, side) {
    this.side = side;
    this.root = root;
    this.bones = {};
    root.traverse((o) => {
      if (o.isBone || /finger|thumb|wrist/.test(o.name)) this.bones[o.name] = o;
      if (o.isMesh) {
        o.material = toon(COLORS.PAPER);
        o.frustumCulled = false;
      }
    });
    const b = this.bones;
    this.arm = b.wrist.parent;
    // The model ships every joint as a direct child of the armature: chain them.
    root.updateMatrixWorld(true);
    for (const f of ['thumb', ...FINGERS]) {
      const chain = f === 'thumb'
        ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip']
        : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
      let parent = b.wrist;
      for (const seg of chain) {
        parent.attach(b[`${f}-${seg}`]);
        parent = b[`${f}-${seg}`];
      }
    }
    this.rest = {};
    for (const [n, bone] of Object.entries(b)) this.rest[n] = bone.quaternion.clone();

    // Hand frame in model space: forward (wrist → knuckles), side (pinky → index), back of hand.
    const at = (n) => this.at(n);
    const fwd = at('middle-finger-phalanx-proximal').sub(at('wrist')).normalize();
    const side_ = at('index-finger-phalanx-proximal').sub(at('pinky-finger-phalanx-proximal')).normalize();
    let back = new THREE.Vector3().crossVectors(fwd, side_).normalize();
    if (side === 'left') back.negate();
    const across = new THREE.Vector3().crossVectors(fwd, back).normalize(); // towards the pinky side
    back = new THREE.Vector3().crossVectors(across, fwd).normalize();
    this.frame = { fwd, back, across };
    // Bend direction checks (the left model may be mirrored).
    this.curlSign = 1;
    this.setPose({ fingers: [[-30]] });
    const t1 = at('index-finger-tip');
    this.setPose({});
    const t0 = at('index-finger-tip');
    if (t1.sub(t0).dot(back) > 0) this.curlSign = -1;
    this.spreadSign = 1;
    this.setPose({ fingers: [[0, 0, 0, 15]] });
    const s1 = at('index-finger-tip');
    this.setPose({});
    if (s1.sub(t0).dot(side_) < 0) this.spreadSign = -1;

    // Palm-side direction of every bone in its own frame, measured at rest (for pad()).
    this._palmLocal = {};
    for (const [n, bone] of Object.entries(b)) {
      this._palmLocal[n] = back.clone().negate().applyQuaternion(this._armQuat(bone).invert());
    }

    // base: model space → placement frame (fingers +X, back +Y).
    const m = new THREE.Matrix4().makeBasis(fwd, back, across).invert();
    this.base = new THREE.Group();
    this.base.quaternion.setFromRotationMatrix(m);
    this.base.add(root);
    // Put the wrist-to-knuckle centre at the origin.
    this.base.updateMatrixWorld(true);
    const palm = at('middle-finger-metacarpal');
    root.position.sub(palm);
    this.holder = new THREE.Group();
    this.holder.add(this.base);
    this.props = new THREE.Group();
    this.arm.add(this.props);
  }

  /* A forearm continuing from the wrist (model space), slightly flattened like a real one.
     `sleeve`: a colour for a sleeve that starts `cuff` metres from the wrist, or null for a bare arm. */
  addForearm({ length = 0.3, wristR = 0.024, elbowR = 0.033, sleeve = null, cuff = 0.1 } = {}) {
    if (this.forearm) this.arm.remove(this.forearm);
    this.setPose({});
    // The forearm hangs off a pivot at the wrist, so the wrist can bend (setWristBend).
    const g = new THREE.Group();
    const dir = this.frame.fwd.clone().negate(); // from the wrist towards the elbow
    const start = this.at('wrist').add(this.frame.fwd.clone().multiplyScalar(0.012));
    g.position.copy(start);
    const piece = (from, to, r0, r1, color) => {
      const len = to - from;
      const geo = new THREE.CylinderGeometry(r1, r0, len, 28, 1, true);
      const m = new THREE.Mesh(geo, toon(color));
      // Cylinder axis is +Y: point it along `dir`, flatten across the back of the hand.
      const basis = new THREE.Matrix4().makeBasis(this.frame.across.clone().multiplyScalar(1.15), dir, this.frame.back.clone().multiplyScalar(0.78));
      m.matrixAutoUpdate = false;
      m.matrix.copy(basis).setPosition(dir.clone().multiplyScalar(from + len / 2));
      m.frustumCulled = false;
      g.add(m);
    };
    const rAt = (d) => wristR + (elbowR - wristR) * (d / length);
    if (sleeve == null) {
      piece(0, length, wristR, elbowR, COLORS.PAPER);
    } else {
      piece(0, cuff + 0.004, wristR, rAt(cuff + 0.004), COLORS.PAPER);
      piece(cuff, length, rAt(cuff) * 1.12, elbowR * 1.15, sleeve);
    }
    this.forearm = g;
    this.forearmInfo = { start, dir, length };
    this.arm.add(g);
    this.setWristBend(0, 0);
    return g;
  }

  /* Bend the wrist: `side` turns the forearm sideways (towards the thumb is +), `lift` bends it
     towards the back of the hand (+) or the palm (−). Degrees; a real wrist manages about ±30 / ±60. */
  setWristBend(side = 0, lift = 0) {
    if (!this.forearm) return;
    const d = THREE.MathUtils.degToRad;
    const q = new THREE.Quaternion().setFromAxisAngle(this.frame.back, d(side))
      .multiply(new THREE.Quaternion().setFromAxisAngle(this.frame.across, d(lift)));
    this.forearm.quaternion.copy(q);
    this.wristBend = [side, lift];
    this.root.updateMatrixWorld(true);
  }

  // The forearm as a capsule in world space (for collision checks): [wrist, a point 18 cm up the arm].
  forearmWorld() {
    const f = this.forearm;
    f.updateMatrixWorld(true);
    const a = new THREE.Vector3().setFromMatrixPosition(f.matrixWorld);
    const b = this.forearmInfo.dir.clone().multiplyScalar(0.18).applyMatrix4(f.matrixWorld);
    return [a, b];
  }

  // A bone's rotation relative to the armature.
  _armQuat(bone) {
    return bone.getWorldQuaternion(new THREE.Quaternion())
      .premultiply(this.arm.getWorldQuaternion(new THREE.Quaternion()).invert());
  }

  // Joint position in model (armature) space.
  at(name) {
    return this.arm.worldToLocal(this.bones[name].getWorldPosition(new THREE.Vector3()));
  }

  /* The pad of a finger segment: a point on the skin of its palm side, and the direction the pad faces.
     `seg` e.g. 'index-finger-phalanx-distal'; `t` = how far along the segment (0 = base, 1 = next joint);
     `skin` = distance from the joint line to the skin (m). Model space. */
  pad(seg, t = 0.6, skin = 0.0075) {
    const bone = this.bones[seg];
    const next = bone.children.find((c) => c.isBone || /finger|thumb/.test(c.name));
    const a = this.at(seg), b = this.at(next.name);
    const q = this._armQuat(bone);
    const n = this._palmLocal[seg].clone().applyQuaternion(q).normalize();
    const p = a.lerp(b, t).add(n.clone().multiplyScalar(skin));
    return { p, n };
  }

  /* Signed distances (m) of sample points along every finger and the thumb from a plane (point c, normal n),
     counted only where the point lies within the note's extent. Used to keep fingers out of the notes. */
  sides(c, n, x, halfW, halfH, skin = 0.007) {
    const z = new THREE.Vector3().crossVectors(x, n).normalize();
    const out = { thumb: [], fingers: [] };
    for (const f of ['thumb', ...FINGERS]) {
      const chain = f === 'thumb' ? [...THUMB, 'thumb-tip'] : [`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`];
      for (let i = 0; i < chain.length - 1; i++) {
        const a = this.at(chain[i]), b = this.at(chain[i + 1]);
        for (const t of [0, 0.5, 1]) {
          const p = a.clone().lerp(b, t).sub(c);
          if (Math.abs(p.dot(x)) > halfW + skin || Math.abs(p.dot(z)) > halfH + skin) continue;
          (f === 'thumb' ? out.thumb : out.fingers).push(p.dot(n));
        }
      }
    }
    return out;
  }

  // Model-space frame → world matrix helpers.
  modelToWorld() {
    this.holder.updateMatrixWorld(true);
    return this.arm.matrixWorld.clone();
  }

  /* Move the holder so that a frame given in model space (centre c, axes x, n) lands on a world frame (C, X, N). */
  alignTo(c, x, n, C, X, N) {
    this.holder.position.set(0, 0, 0);
    this.holder.quaternion.identity();
    this.holder.updateMatrixWorld(true);
    const L = this.arm.matrixWorld.clone(); // arm → world with holder at identity
    const zl = new THREE.Vector3().crossVectors(x, n).normalize();
    const Zw = new THREE.Vector3().crossVectors(X, N).normalize();
    const local = new THREE.Matrix4().makeBasis(x.clone().normalize(), n.clone().normalize(), zl).setPosition(c);
    const target = new THREE.Matrix4().makeBasis(X.clone().normalize(), N.clone().normalize(), Zw).setPosition(C);
    const M = target.multiply(local.invert()).multiply(L.invert());
    M.decompose(this.holder.position, this.holder.quaternion, new THREE.Vector3());
    this.holder.updateMatrixWorld(true);
  }

  // Joint position in world space.
  world(name) {
    return this.bones[name].getWorldPosition(new THREE.Vector3());
  }

  /* Copy a real hand's shape onto this hand.
     `lm`: the 21 MediaPipe world landmarks of a hand (metres; x right, y down, z away from camera).
     Each finger bone is turned to point where the real bone points (the palm is matched first).
     Returns { quats, orient }:
       quats  — local rotation of every finger bone (a pose: pass { quats } to setPose)
       orient — how the hand was turned towards the camera that took the photo
                (rotation from this hand's model space to camera space: x right, y up, z towards you). */
  applyLandmarks(lm) {
    this.setPose({});
    const L = lm.map((p) => new THREE.Vector3(p.x, -p.y, -p.z));
    const basis = (f, s) => {
      f = f.clone().normalize();
      const n = new THREE.Vector3().crossVectors(f, s).normalize();
      const s2 = new THREE.Vector3().crossVectors(n, f).normalize();
      return new THREE.Matrix4().makeBasis(f, s2, n);
    };
    const at = (n) => this.at(n);
    const Brig = basis(at('middle-finger-phalanx-proximal').sub(at('wrist')), at('index-finger-phalanx-proximal').sub(at('pinky-finger-phalanx-proximal')));
    const Blm = basis(L[9].clone().sub(L[0]), L[5].clone().sub(L[17]));
    const toModel = Brig.clone().multiply(Blm.clone().transpose()); // camera space → model space
    const T = (k) => L[k].clone().sub(L[0]).applyMatrix4(toModel);
    const CHAINS = [
      [['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'], [1, 2, 3, 4]],
      ...FINGERS.map((f, i) => [[`${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`], [5 + 4 * i, 6 + 4 * i, 7 + 4 * i, 8 + 4 * i]]),
    ];
    const quats = {};
    for (const [bonesIn, ks] of CHAINS) {
      for (let i = 0; i < 3; i++) {
        const bone = this.bones[bonesIn[i]];
        const cur = at(bonesIn[i + 1]).sub(at(bonesIn[i])).normalize();
        const tgt = T(ks[i + 1]).sub(T(ks[i])).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(cur, tgt);
        const armNew = this._armQuat(bone).premultiply(q);
        bone.quaternion.copy(this._armQuat(bone.parent).invert().multiply(armNew));
        this.root.updateMatrixWorld(true);
        quats[bonesIn[i]] = bone.quaternion.toArray().map((v) => +v.toFixed(5));
      }
    }
    const orient = new THREE.Quaternion().setFromRotationMatrix(Blm.clone().multiply(Brig.clone().transpose()));
    return { quats, orient: orient.toArray().map((v) => +v.toFixed(5)) };
  }

  setPose(pose = {}) {
    const b = this.bones;
    for (const [n, q] of Object.entries(this.rest)) b[n].quaternion.copy(q);
    const rot = (name, x = 0, y = 0, z = 0) => {
      b[name].quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(x), deg(y), deg(z), 'XYZ')));
    };
    if (pose.quats) {
      // A captured pose: local rotations per bone. With `thumb` (angles, as below) as well, the
      // thumb uses those angles instead of its captured rotation.
      for (const [n, q] of Object.entries(pose.quats)) {
        if (b[n] && !(pose.thumb && THUMB.includes(n))) b[n].quaternion.fromArray(q);
      }
      (pose.thumb || []).forEach((r, i) => rot(THUMB[i], ...r));
      this.root.updateMatrixWorld(true);
      return;
    }
    const cs = this.curlSign, ss = this.spreadSign;
    (pose.fingers || []).forEach((f, i) => {
      const [p = 0, mid = 0, d = 0, s = 0] = f;
      rot(`${FINGERS[i]}-${SEG[0]}`, p * cs, s * ss, 0);
      rot(`${FINGERS[i]}-${SEG[1]}`, mid * cs);
      rot(`${FINGERS[i]}-${SEG[2]}`, d * cs);
    });
    (pose.thumb || []).forEach((r, i) => rot(THUMB[i], ...r));
    this.root.updateMatrixWorld(true);
  }

  /* Swing the whole thumb from its base (the joint at the wrist) so that pad() lands on target(),
     keeping the rest of the thumb exactly as posed: the way a real thumb closes on something.
     Returns a captured-style pose ({ quats }). `avoid` adds a penalty (e.g. passing through notes). */
  swingThumb(pose, target, { avoid = null, maxDeg = 40 } = {}) {
    this.setPose(pose);
    const meta = this.bones['thumb-metacarpal'];
    const q0 = meta.quaternion.clone();
    const base = this.at('thumb-metacarpal');
    const dir = this.at('thumb-tip').sub(base).normalize();
    const goal0 = target().clone().sub(base);
    let a1 = new THREE.Vector3().crossVectors(dir, goal0).normalize();
    if (a1.lengthSq() < 1e-6) a1 = new THREE.Vector3(1, 0, 0);
    const a2 = new THREE.Vector3().crossVectors(dir, a1).normalize();
    const parentArm = this._armQuat(meta.parent);
    const armQ0 = this._armQuat(meta);
    const pad = () => this.at('thumb-phalanx-distal').lerp(this.at('thumb-tip'), 0.5);
    const apply = (v) => {
      const R = new THREE.Quaternion().setFromAxisAngle(a1, THREE.MathUtils.degToRad(v[0]))
        .multiply(new THREE.Quaternion().setFromAxisAngle(a2, THREE.MathUtils.degToRad(v[1])));
      meta.quaternion.copy(parentArm.clone().invert().multiply(R.multiply(armQ0)));
      this.root.updateMatrixWorld(true);
    };
    const cost = (v) => {
      apply(v);
      return pad().distanceTo(target()) + (avoid ? avoid() : 0) + 0.00004 * (v[0] * v[0] + v[1] * v[1]) / 10
        + Math.max(0, Math.hypot(v[0], v[1]) - maxDeg) * 0.01;
    };
    let v = [0, 0], c = cost(v);
    for (let step = 8; step > 0.1;) {
      let imp = false;
      for (let i = 0; i < 2; i++) for (const d of [step, -step]) {
        const w = v.slice(); w[i] += d;
        const cw = cost(w);
        if (cw < c) { c = cw; v = w; imp = true; }
      }
      if (!imp) step /= 2;
    }
    apply(v);
    const quats = { ...pose.quats, 'thumb-metacarpal': meta.quaternion.toArray() };
    meta.quaternion.copy(q0);
    this.setPose({ quats });
    return { pose: { quats }, mm: +(pad().distanceTo(target()) * 1000).toFixed(1), deg: v.map((x) => +x.toFixed(1)) };
  }

  /* A captured pose's thumb as angles (the form setPose / solveThumb use), so it can be fine-tuned. */
  thumbAngles(quats) {
    return THUMB.map((n) => {
      const q = this.rest[n].clone().invert().multiply(new THREE.Quaternion().fromArray(quats[n]));
      const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
      return [e.x, e.y, e.z].map((r) => +THREE.MathUtils.radToDeg(r).toFixed(1));
    });
  }

  /* Thumb angles (and optionally index curl) that bring the thumb tip to target() (model space). */
  solveThumb(fingers, target, { index = false, indexLim = [[-70, 0], [-80, 0], [-60, 0]], starts = 30, avoid = null, seed = null, wide = false } = {}) {
    // `wide` allows the thumb to reach across in front of the fingers (opposition), with a small
    // cost on big angles so it stays natural.
    const lim = wide
      ? [[-90, 90], [-90, 90], [-80, 80], [-80, 40], [-40, 80], [-40, 40], [-40, 40], [-40, 90]]
      : [[-60, 60], [-60, 60], [-60, 60], [-50, 30], [-30, 50], [-30, 30], [-30, 30], [-30, 60]];
    if (index) lim.push(...indexLim);
    // `fingers` may also be a captured pose ({ quats }): its fingers are kept and the thumb solved.
    const twist = seed ? seed[2][2] || 0 : 0;
    const mk = (v) => {
      const thumb = [[v[0], v[1], v[2]], [v[3], v[4], v[5]], [v[6], v[7], twist]];
      if (!Array.isArray(fingers)) return { quats: fingers.quats, thumb };
      return { fingers: index ? [[v[8], v[9], v[10], fingers[0][3] || 0], ...fingers.slice(1)] : fingers, thumb };
    };
    const cost = (v) => {
      this.setPose(mk(v));
      let pen = 0;
      v.forEach((x, i) => { pen += Math.max(0, lim[i][0] - x, x - lim[i][1]) * 0.002 + (wide ? Math.abs(x) * 0.00002 : 0); });
      if (avoid) pen += avoid();
      return this.at('thumb-tip').distanceTo(target()) + pen;
    };
    let best = null;
    // With a seed (a pose's thumb angles), search only near it so the thumb moves continuously.
    const seedV = seed ? [...seed[0], ...seed[1], seed[2][0], seed[2][1]] : null;
    for (let s = 0; s < (seedV ? 1 : starts); s++) {
      let v = seedV ? seedV.slice() : lim.map(([a, bb]) => a + Math.random() * (bb - a));
      let c = cost(v);
      for (let step = 16; step > 0.25;) {
        let imp = false;
        for (let i = 0; i < v.length; i++) for (const d of [step, -step]) {
          const w = v.slice(); w[i] += d;
          const cc = cost(w);
          if (cc < c) { c = cc; v = w; imp = true; }
        }
        if (!imp) step /= 2;
      }
      if (!best || c < best.c) best = { c, v };
    }
    const pose = mk(best.v.map((x) => Math.round(x * 2) / 2));
    this.setPose(pose);
    return { pose, mm: +(best.c * 1000).toFixed(1) };
  }
}

/* ---------- Props ---------- */

// A box oriented by a basis (x = long side, y = thin side, z = short side), centred at c.
// `bend` (m) curls the two long edges towards +y by that much, like a note gripped across its width.
export function slab(parent, w, t, h, color, [x, y, z], c, bend = 0) {
  const geo = new THREE.BoxGeometry(w, t, h, 1, 1, bend ? 10 : 1);
  if (bend) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const k = pos.getZ(i) / (h / 2);
      pos.setY(i, pos.getY(i) + bend * k * k);
    }
    geo.computeVertexNormals();
  }
  const m = new THREE.Mesh(geo, toon(color));
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(x, y, z).setPosition(c);
  parent.add(m);
  return m;
}

// A banknote: ink card with a slightly smaller mint face on each side (mint note, black border).
// Notes live on layer 1 so the ink renderer can leave them out of the edge pass (their border
// is part of the drawing), and they skip the outline hull too.
export const NOTE_LAYER = 1;
export function note(parent, x, n, z, c, w = 0.11, h = 0.05, bend = 0) {
  const g = new THREE.Group();
  slab(g, w, 0.0008, h, COLORS.INK, [x, n, z], c, bend);
  for (const s of [1, -1]) {
    // the inner face follows the same curl, scaled to its slightly smaller width
    const hb = (h - 0.005) / h;
    slab(g, w - 0.005, 0.0004, h - 0.005, COLORS.NOTE, [x, n, z], c.clone().add(n.clone().multiplyScalar(s * 0.0006)), bend * hb * hb);
  }
  g.userData = { w, h, bend };
  g.traverse((o) => {
    o.layers.set(NOTE_LAYER);
    if (o.material) o.material.userData.outlineParameters = { visible: false };
  });
  parent.add(g);
  return g;
}
