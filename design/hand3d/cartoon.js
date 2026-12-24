/* A chunky cartoon hand, built in code (no model file), with joints that move like a real hand's.

   Look: the 3D emoji hands. The shape is a sculpted hand made from the 🖐 reference (bake-hand.mjs →
   hand-mesh.js); skin.js bends it with the joints below, so fingers curve and keep their thickness.
   One plain sleeve. studio.js lights and colours it.

   Joints (right hand; back of the hand faces +Z, fingers point +Y, thumb on the −X side):
     fingers — knuckle (MCP): bends forward −25…90°, spreads ±18°
               middle (PIP): hinge 0…105°      tip (DIP): hinge 0…80° (follows PIP if not given)
     thumb   — base (CMC): bends across the palm −30…60°, swings out −10…70°
               middle (MCP): hinge −10…60°     tip (IP): hinge −20…85°
   A pose can only say how far each joint bends, so twisted or backwards fingers can't happen. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createSkin } from './skin.js';

const deg = THREE.MathUtils.degToRad;
export const FINGERS = ['index', 'middle', 'ring', 'pinky'];
export const LIMITS = {
  mcp: [-25, 90], spread: [-18, 18], pip: [0, 105], dip: [0, 80],
  cmcFlex: [-35, 60], cmcAbd: [-25, 70], tmcp: [-20, 60], ip: [-20, 85],
  // wrist: bending towards the thumb side (radial) up to 20°, the little-finger side up to 35°;
  // flexing the palm forward up to 60°, back up to 50°
  wristDev: [-35, 20], wristFlex: [-60, 50],
};
const clampTo = (v, [a, b]) => Math.min(b, Math.max(a, v));

/* The sculpted hand's own bones (hand space, metres), measured on its cross-sections: where each
   finger's knuckle and tip joint sit inside it. */
const M = (x, y, z) => new THREE.Vector3((x - 0.072) * 0.175, (y + 0.47) * 0.175 - 0.012, (z + 0.01) * 0.175);
const BIND = {
  index: [M(-0.0855, 0, -0.017), M(-0.0948, 0.360, 0.0005)],
  middle: [M(0.068, 0, -0.010), M(0.076, 0.420, 0.0115)],
  ring: [M(0.218, 0, 0), M(0.240, 0.373, 0.024)],
  pinky: [M(0.358, -0.070, 0.010), M(0.396, 0.198, 0.0275)],
  thumb: [M(-0.060, -0.360, -0.058), M(-0.190, -0.185, -0.059), M(-0.286, -0.070, -0.057), M(-0.360, -0.003, -0.053)],
};
const BIND_THUMB = { cmcFlex: -20.5, cmcAbd: 5.5, mcp: -20, ip: -3.3 }; // the thumb's pose in the sculpture
const DEEP = 0.03; // the fingers' centre lines start this far below their knuckles, inside the palm

/* Proportions (metres), after the 👏 reference: palm a little narrower than sculpted, fingers a little
   longer and closer together. palmPoint moves the palm; the fingers follow their joints. */
const ramp = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const WRIST = { x: 0.0274, z: 0.0215, cz: -0.0065 }; // the wrist's half width and thickness: fits inside the sleeve
const palmPoint = (p, half) => {
  // half: how far the sculpture reaches at this height, { x0, x1, z0, z1 }. From the palm's widest part
  // down it narrows smoothly to a round wrist that runs on into the sleeve.
  const y = p.y, k = ramp((0.056 - y) / 0.054), mid = (a, b) => (a + b) / 2;
  const cx = mid(half.x0, half.x1), cz = mid(half.z0, half.z1), hx = (half.x1 - half.x0) / 2, hz = (half.z1 - half.z0) / 2;
  const wide = p.x * 0.86 - 0.007 * ramp(y / 0.07);
  p.x = wide + k * ((p.x - cx) / hx * WRIST.x - wide);
  p.z = p.z + k * (WRIST.cz + (p.z - cz) / hz * WRIST.z - p.z);
  p.y = (y + 0.012) * 1.06 - 0.012 - 0.02 * ramp((0.004 - y) / 0.016);
  return p;
};
const FINGER_DEF = {
  //        knuckle x, y, z,     fan°, lengths [prox, mid, tip],   radii [prox, mid, tip]
  index: { x: -0.0307, y: 0.0752, z: -0.0012, fan: -6, len: [0.0315, 0.0202, 0.0176], r: [0.0115, 0.0113, 0.0108] },
  middle: { x: -0.0076, y: 0.0752, z: 0, fan: -1.5, len: [0.0364, 0.0243, 0.0202], r: [0.0123, 0.0121, 0.0116] },
  ring: { x: 0.0150, y: 0.0752, z: 0.0017, fan: 3.5, len: [0.0326, 0.0211, 0.0181], r: [0.0113, 0.0111, 0.0106] },
  pinky: { x: 0.0365, y: 0.0622, z: 0.0035, fan: 9, len: [0.0234, 0.0146, 0.0136], r: [0.0102, 0.0099, 0.0094] },
};
/* Thumb, as in the emoji: shorter than the fingers, thick at the base where it flows into the palm,
   tapering a little to a round tip. */
const THUMB_DEF = { base: new THREE.Vector3(-0.0200, 0.0084, -0.0084), len: [0.0382, 0.0275, 0.0195], r: [0.0190, 0.0136, 0.0128], rTip: 0.0112 };
// for the grip in anim.js: the index finger's middle segment, and the thumb at the centre of its pad
export const R_INDEX = FINGER_DEF.index.r[1], R_THUMB = (THUMB_DEF.r[2] + THUMB_DEF.rTip) / 2;

// Skin tones to choose from (emoji-style range, light → dark). The animation takes one by name.
export const SKIN_TONES = {
  // the default emoji yellow, then light → dark; base colours tuned so the lit hand, as rendered,
  // matches the reference emoji
  yellow: 0xffcb40,
  light: 0xe3dcca,
  'medium-light': 0xc9b399,
  medium: 0x9f7a63,
  'medium-dark': 0x6c5043,
  dark: 0x3d2d2a,
};
export const DEFAULT_SKIN = 'yellow';
export const SLEEVE = 0x0080c8; // sleeve blue matched to the reference as rendered
const skinColor = (s) => (typeof s === 'string' ? SKIN_TONES[s] ?? SKIN_TONES[DEFAULT_SKIN] : s);

export class CartoonHand {
  constructor({ sleeve = SLEEVE, skin = DEFAULT_SKIN } = {}) {
    this.holder = new THREE.Group(); // place/turn the whole hand with this
    this.root = new THREE.Group(); // hand space: wrist at the origin
    this.holder.add(this.root);

    // Joint frames (the skeleton): plain groups; the surface is rebuilt from them.
    this.joints = {};
    for (const f of FINGERS) {
      const d = FINGER_DEF[f];
      const knuckle = new THREE.Group();
      knuckle.position.set(d.x, d.y, d.z);
      const fan = new THREE.Group(); // fixed fan of the fingers
      fan.rotation.z = -deg(d.fan);
      knuckle.add(fan);
      const mcp = new THREE.Group(); fan.add(mcp);
      const pip = new THREE.Group(); pip.position.y = d.len[0]; mcp.add(pip);
      const dip = new THREE.Group(); dip.position.y = d.len[1]; pip.add(dip);
      const tip = new THREE.Group(); tip.position.y = d.len[2]; dip.add(tip);
      this.root.add(knuckle);
      this.joints[f] = { mcp, pip, dip, tip };
    }
    {
      const d = THUMB_DEF;
      const base = new THREE.Group();
      base.position.copy(d.base);
      // At rest the thumb points up and out at 30°, turned so its pad faces the fingers,
      // and sits a little in front of the palm.
      base.rotation.set(-deg(18), deg(-55), deg(30), 'ZYX');
      const cmc = new THREE.Group(); base.add(cmc);
      const mcp = new THREE.Group(); mcp.position.y = d.len[0]; cmc.add(mcp);
      const ip = new THREE.Group(); ip.position.y = d.len[1]; mcp.add(ip);
      const tip = new THREE.Group(); tip.position.y = d.len[2]; ip.add(tip);
      this.root.add(base);
      this.joints.thumb = { cmc, mcp, ip, tip };
    }

    // Surface.
    this.material = skinMaterial(skinColor(skin));
    this.skin = sculpture(this);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.skin.count * 3), 3));
    g.setIndex(new THREE.BufferAttribute(this.skin.faces, 1));
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData.look = 'skin'; // how studio.js colours it
    this.root.add(this.mesh);

    // Sleeve down the forearm (−Y): one plain sleeve, starting just below the wrist. Its edge is a soft
    // rolled lip and it is hollow behind it, so the wrist comes out of an opening, not out of a lid.
    this.forearm = new THREE.Group();
    this.forearm.position.set(0, 0.006, -0.0065);
    const R = 0.0365, LIP = 0.0042, TOP = -0.004; // outer radius, half the cloth's thickness, the edge
    const pts = [[0, -0.36], [R, -0.36], [R, TOP - 0.03]];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI;
      pts.push([R - LIP + LIP * Math.cos(a), TOP - LIP + LIP * Math.sin(a)]);
    }
    pts.push([R - 2 * LIP, TOP - 0.03], [0, TOP - 0.03]);
    this.sleeve = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 96),
      new THREE.MeshPhysicalMaterial({ color: sleeve, roughness: 0.6, sheen: 0.1, sheenColor: 0xffffff }));
    this.sleeve.castShadow = this.sleeve.receiveShadow = true;
    this.sleeve.scale.set(1, 1, 0.82);
    this.sleeve.userData.look = 'sleeve';
    this.forearm.add(this.sleeve);
    this.root.add(this.forearm);

    this.setWrist(0, 0);
    this.setPose({});
  }

  /* Bend the wrist (degrees): dev > 0 bends the hand towards the thumb side, < 0 towards the little
     finger; flex > 0 bends the palm forward, < 0 back. Clamped to real ranges. The hand stays put;
     the forearm turns about the wrist. */
  setWrist(dev = 0, flex = 0) {
    this.wrist = { dev: clampTo(dev, LIMITS.wristDev), flex: clampTo(flex, LIMITS.wristFlex) };
    this.forearm.rotation.set(-deg(this.wrist.flex), 0, deg(this.wrist.dev), 'XZY');
    this.root.updateMatrixWorld(true);
  }
  // Direction up the forearm, from the wrist towards the elbow (world space).
  armDir() { return new THREE.Vector3(0, -1, 0).transformDirection(this.forearm.matrixWorld); }

  setSkin(skin) { this.material.color.setHex(skinColor(skin)); }

  /* Pose: { index: { mcp, pip, dip?, spread }, middle…, ring…, pinky…, thumb: { cmcFlex, cmcAbd, mcp, ip } }
     in degrees; anything left out is 0; everything is clamped to the joint limits. */
  setPose(pose = {}, { surface = true } = {}) {
    for (const f of FINGERS) {
      const p = pose[f] || {};
      const j = this.joints[f];
      const pip = clampTo(p.pip || 0, LIMITS.pip);
      const dip = clampTo(p.dip ?? pip * 0.68, LIMITS.dip);
      j.mcp.rotation.set(-deg(clampTo(p.mcp || 0, LIMITS.mcp)), 0, -deg(clampTo(p.spread || 0, LIMITS.spread)), 'ZXY');
      j.pip.rotation.set(-deg(pip), 0, 0);
      j.dip.rotation.set(-deg(dip), 0, 0);
    }
    const t = pose.thumb || {};
    const tj = this.joints.thumb;
    tj.cmc.rotation.set(-deg(clampTo(t.cmcFlex || 0, LIMITS.cmcFlex)), 0, deg(clampTo(t.cmcAbd || 0, LIMITS.cmcAbd)), 'ZXY');
    tj.mcp.rotation.set(-deg(clampTo(t.mcp || 0, LIMITS.tmcp)), 0, 0);
    tj.ip.rotation.set(-deg(clampTo(t.ip || 0, LIMITS.ip)), 0, 0);
    this.pose = pose;
    this.root.updateMatrixWorld(true);
    if (surface) this._rebuild();
  }

  // Centre of a segment's pad region (on the bone line) — thumb: middle of its last segment.
  thumbPad() { return this.at(this.joints.thumb.ip).lerp(this.at(this.joints.thumb.tip), 0.5); }
  // The thumb-side direction of a finger segment (hand space).
  radial(f, joint = 'pip') {
    const q = this.joints[f][joint].getWorldQuaternion(new THREE.Quaternion()).premultiply(this.root.getWorldQuaternion(new THREE.Quaternion()).invert());
    return new THREE.Vector3(-1, 0, 0).applyQuaternion(q).normalize();
  }

  /* Find thumb angles (within the limits) that bring the thumb pad to target() (hand space).
     The fingers stay as they are. `avoid` adds a penalty; returns the pose with the thumb set. */
  solveThumb(target, { avoid = null, start = null } = {}) {
    const base = { ...this.pose };
    const keys = ['cmcFlex', 'cmcAbd', 'mcp', 'ip'];
    const lim = [LIMITS.cmcFlex, LIMITS.cmcAbd, LIMITS.tmcp, LIMITS.ip];
    const s0 = start || base.thumb || {};
    let v = keys.map((k, i) => clampTo(s0[k] || 0, lim[i]));
    const set = (w) => this.setPose({ ...base, thumb: Object.fromEntries(keys.map((k, i) => [k, w[i]])) }, { surface: false });
    const cost = (w) => {
      set(w);
      // a natural thumb bends its two hinges together
      return this.thumbPad().distanceTo(target()) + 0.00004 * Math.abs(w[3] - 1.2 * w[2]) + (avoid ? avoid() : 0);
    };
    let c = cost(v);
    for (let step = 16; step > 0.4;) {
      let imp = false;
      for (let i = 0; i < 4; i++) for (const d of [step, -step]) {
        const w = v.slice(); w[i] = clampTo(w[i] + d, lim[i]);
        const cw = cost(w);
        if (cw < c) { c = cw; v = w; imp = true; }
      }
      if (!imp) step /= 2;
    }
    const pose = { ...base, thumb: Object.fromEntries(keys.map((k, i) => [k, Math.round(v[i] * 2) / 2])) };
    this.setPose(pose);
    return { pose, mm: +(this.thumbPad().distanceTo(target()) * 1000).toFixed(1) };
  }

  // Joint position in hand space.
  at(group) {
    return group.getWorldPosition(new THREE.Vector3()).applyMatrix4(this.root.matrixWorld.clone().invert());
  }

  // The hand as capsules in hand space (also used for collision checks).
  capsules() {
    const out = [];
    for (const f of FINGERS) {
      const j = this.joints[f], d = FINGER_DEF[f];
      const pts = [j.mcp, j.pip, j.dip, j.tip].map((g) => this.at(g));
      for (let i = 0; i < 3; i++) out.push({ finger: f, seg: i, a: pts[i], b: pts[i + 1], ra: d.r[i], rb: i < 2 ? d.r[i + 1] : d.r[i] * 0.93 });
    }
    const tj = this.joints.thumb, td = THUMB_DEF;
    const tp = [tj.cmc, tj.mcp, tj.ip, tj.tip].map((g) => this.at(g));
    for (let i = 0; i < 3; i++) out.push({ finger: 'thumb', seg: i, a: tp[i], b: tp[i + 1], ra: td.r[i], rb: i < 2 ? td.r[i + 1] : td.rTip });
    return out;
  }

  // The surface for the current pose: the sculpted hand bent along the joints (skin.js).
  _rebuild() {
    const g = this.mesh.geometry;
    this.skin.pose(this.chains(), g.attributes.position.array);
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }

  // The fingers' and the thumb's centre lines (hand space) for skin.js: the joints, and at each the
  // sideways axis its bone turns about.
  chains() {
    const inv = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const side = (g) => new THREE.Vector3(1, 0, 0).applyQuaternion(g.getWorldQuaternion(new THREE.Quaternion()).premultiply(inv));
    const out = FINGERS.map((f) => {
      const j = this.joints[f], d = FINGER_DEF[f], k = this.at(j.mcp);
      const deep = new THREE.Vector3(-Math.sin(deg(d.fan)) * DEEP * 0.4, -DEEP, 0).add(k);
      return { pts: [deep, k, this.at(j.pip), this.at(j.dip), this.at(j.tip)], x: [new THREE.Vector3(1, 0, 0), side(j.mcp), side(j.pip), side(j.dip), side(j.dip)] };
    });
    const t = this.joints.thumb;
    out.push({ pts: [t.cmc, t.mcp, t.ip, t.tip].map((g) => this.at(g)), x: [side(t.cmc), side(t.mcp), side(t.ip), side(t.ip)] });
    return out;
  }
}

/* The sculpted hand tied to the joints; worked out once, shared by all hands. */
let shared = null;
function sculpture(hand) {
  if (shared) return shared;
  const X = new THREE.Vector3(1, 0, 0);
  const bind = FINGERS.map((f) => {
    const [k, t] = BIND[f], d = FINGER_DEF[f], sum = d.len[0] + d.len[1] + d.len[2];
    const on = (l) => k.clone().lerp(t, l / sum);
    const dir = t.clone().sub(k).normalize();
    return { pts: [k.clone().addScaledVector(dir, -DEEP), k, on(d.len[0]), on(d.len[0] + d.len[1]), t], x: [X, X, X, X, X].map((v) => v.clone()) };
  });
  hand.setPose({ thumb: BIND_THUMB }, { surface: false });
  bind.push({ pts: BIND.thumb, x: hand.chains()[4].x });
  shared = createSkin({ bind, radius: [...FINGERS.map((f) => [...FINGER_DEF[f].r, FINGER_DEF[f].r[2] * 0.97]), [...THUMB_DEF.r, THUMB_DEF.rTip]], bend: [0.011, 0.011, 0.011, 0.011, 0.014], palm: palmPoint });
  return shared;
}

// Colour of the edges turning away from the viewer, as in the references: the yellow deepens to orange.
const EDGE = new THREE.Color(0.95, 0.56, 0.22);
// …and of the parts in shade: they stay a saturated orange rather than going grey-brown.
const SHADE = new THREE.Color(1.08, 0.86, 0.62);

/* Skin: soft and satin, no glossy coat. The colour deepens and warms at the edges that turn away
   from the viewer (a little like light through skin), and in the creases (vertex colours). */
function skinMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, specularIntensity: 0.3 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.edgeTint = { value: EDGE };
    sh.uniforms.shadeTint = { value: SHADE };
    sh.fragmentShader = 'uniform vec3 edgeTint;\nuniform vec3 shadeTint;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float edge = pow(1.0 - facing, 1.3);
        diffuseColor.rgb *= mix(vec3(1.0), edgeTint, edge);
      }`)
      .replace('#include <opaque_fragment>', `{
        // how much light reaches this point, relative to the skin colour: in shade, warm the colour
        const vec3 L = vec3(0.2126, 0.7152, 0.0722);
        float lit = dot(outgoingLight, L) / max(dot(diffuseColor.rgb, L), 1e-3);
        outgoingLight *= mix(vec3(1.0), shadeTint, 1.0 - smoothstep(0.15, 0.95, lit));
      }
      #include <opaque_fragment>`);
  };
  return m;
}

/* Renderer settings for these hands: no filmic tone curve — it greys the yellow (ACES turns it
   brownish); as in the references, the red runs up to full in the light while the green keeps
   rising, so lit skin goes a brighter, purer yellow. Soft shadows. */
export function setupRenderer(gl) {
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.VSMShadowMap;
  gl.toneMapping = THREE.LinearToneMapping;
  gl.toneMappingExposure = 0.88;
  gl.outputColorSpace = THREE.SRGBColorSpace;
  return gl;
}

/* Soft studio lighting with shadows, for a scene that shows these hands. With the renderer it also
   lights the scene with a soft room (image-based light) so the shading wraps smoothly. */
export function addLights(scene, { shadowBox = 0.25, target = new THREE.Vector3(), renderer = null } = {}) {
  if (renderer) {
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.2;
    pm.dispose();
  }
  // sky light from above, a warm bounce from below (the undersides go orange, as in the references)
  const hemi = new THREE.HemisphereLight(0xfff4e0, 0xff9a40, renderer ? 0.75 : 0.85);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff6e0, renderer ? 3.0 : 3.0);
  key.position.copy(target).add(new THREE.Vector3(-0.35, 0.6, 0.55));
  key.target.position.copy(target);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 18;
  key.shadow.blurSamples = 32;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.002;
  const c = key.shadow.camera;
  c.left = -shadowBox; c.right = shadowBox; c.top = shadowBox; c.bottom = -shadowBox; c.near = 0.05; c.far = 2;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xfff0e0, renderer ? 0.6 : 0.9);
  rim.position.copy(target).add(new THREE.Vector3(0.5, 0.3, -0.6));
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe2c8, renderer ? 0.35 : 0.5);
  fill.position.copy(target).add(new THREE.Vector3(0.6, -0.2, 0.4));
  scene.add(fill);
  // warm light bounced up from below, so undersides stay orange rather than brown
  const bounce = new THREE.DirectionalLight(0xffa850, renderer ? 0.7 : 0);
  bounce.position.copy(target).add(new THREE.Vector3(0.1, -0.6, 0.3));
  bounce.target.position.copy(target);
  scene.add(bounce, bounce.target);
  return { hemi, key, rim, fill, bounce };
}
