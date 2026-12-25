/* The hand as the animation uses it: hand.js (the emoji hand on a real hand's joints), a sleeve, a
   skin tone, and what is needed to work out a grip. studio.js lights and colours it.

   Joints (right hand; back of the hand faces +Z, fingers point +Y, thumb on the −X side):
     fingers — knuckle (MCP): bends forward −25…90°, spreads ±18° from their natural fan
               middle (PIP): hinge 0…105°      tip (DIP): hinge 0…80° (follows PIP if not given)
     thumb   — see thumb.js: { flex, abd, mcp, ip } from the open hand
   A pose can only say how far each joint bends, so twisted or backwards fingers can't happen. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createHand } from './hand.js';
import { LIMITS as THUMB } from './thumb.js';

const deg = THREE.MathUtils.degToRad;
export const FINGERS = ['index', 'middle', 'ring', 'pinky'];
export const LIMITS = {
  mcp: [-25, 90], spread: [-18, 18], pip: [0, 105], dip: [0, 80],
  // wrist: bending towards the thumb side (radial) up to 20°, the little-finger side up to 35°;
  // flexing the palm forward up to 60°, back up to 50°
  wristDev: [-35, 20], wristFlex: [-60, 50],
};
const FAN = { index: -2, middle: 0, ring: 2.5, pinky: 6 }; // how the fingers fan out by themselves (degrees)
const clampTo = (v, [a, b]) => Math.min(b, Math.max(a, v));

// How thick the hand is (metres), measured on it (hand.js), for the grip and the collision checks
const RADII = {
  //      at the knuckle, middle joint, end joint
  index: [0.0120, 0.0116, 0.0114], middle: [0.0126, 0.0123, 0.0119], ring: [0.0122, 0.0112, 0.0111], pinky: [0.0110, 0.0099, 0.0096],
  thumb: [0.0130, 0.0110, 0.0112], // base, knuckle, end joint
};
const R_THUMB_TIP = 0.0110;
// for the grip in anim.js: the index finger's middle segment, and the thumb at the centre of its pad
export const R_INDEX = RADII.index[1], R_THUMB = (RADII.thumb[2] + R_THUMB_TIP) / 2;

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
export const SLEEVE_R = 0.039; // the sleeve's radius (metres)
export const SLEEVE = 0x0080c8; // sleeve blue matched to the reference as rendered
const skinColor = (s) => (typeof s === 'string' ? SKIN_TONES[s] ?? SKIN_TONES[DEFAULT_SKIN] : s);

let shared = null; // one hand for everybody: its shape is worked out once
const PARTS = { mcp: 'prox', pip: 'mid', dip: 'dist', tip: 'tip' };

export class CartoonHand {
  constructor({ sleeve = SLEEVE, skin = DEFAULT_SKIN } = {}) {
    this.holder = new THREE.Group(); // place/turn the whole hand with this
    this.root = new THREE.Group(); // hand space: wrist at the origin
    this.holder.add(this.root);
    this.hand = shared = shared || createHand();
    // where each joint is now, by finger: { mcp, pip, dip, tip }; the thumb: { cmc, mcp, ip, tip } (names for at())
    this.joints = Object.fromEntries(FINGERS.map((f) => [f, Object.fromEntries(Object.entries(PARTS).map(([k, b]) => [k, `${f}-${b}`]))]));
    this.joints.thumb = { cmc: 'thumb-meta', mcp: 'thumb-prox', ip: 'thumb-dist', tip: 'thumb-tip' };

    // Surface.
    this.material = skinMaterial(skinColor(skin));
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData.look = 'skin'; // how studio.js colours it
    this.root.add(this.mesh);

    // Sleeve down the forearm (−Y): one plain sleeve, starting just below the wrist. Its edge is a soft
    // rolled lip and it is hollow behind it, so the wrist comes out of an opening, not out of a lid.
    this.forearm = new THREE.Group();
    this.forearm.position.set(0, 0.008, -0.0085);
    const R = SLEEVE_R, LIP = 0.0032, TOP = -0.0175; // outer radius, half the cloth's thickness, the edge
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
    this.setPose({}, { surface: false });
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

  /* Pose: { index: { mcp, pip, dip?, spread }, middle…, ring…, pinky…, thumb: { flex, abd, mcp, ip } }
     in degrees; anything left out is 0; everything is clamped to the joint limits. */
  setPose(pose = {}, { surface = true } = {}) {
    const real = {};
    for (const f of FINGERS) {
      const p = pose[f] || {}, pip = clampTo(p.pip || 0, LIMITS.pip);
      real[f] = { mcp: clampTo(p.mcp || 0, LIMITS.mcp), pip, dip: clampTo(p.dip ?? pip * 0.66, LIMITS.dip), spread: clampTo(p.spread || 0, LIMITS.spread) + FAN[f] };
    }
    const t = pose.thumb || {};
    real.thumb = Object.fromEntries(['flex', 'abd', 'mcp', 'ip'].map((k) => [k, clampTo(t[k] || 0, THUMB[k])]));
    this.real = real; this.bones = this.hand.bones(real);
    this.pose = pose;
    this.root.updateMatrixWorld(true);
    if (surface) this._rebuild();
  }

  // Centre of the thumb's pad (on the bone line): the middle of its last segment.
  thumbPad() { return this.at('thumb-dist').lerp(this.at('thumb-tip'), 0.5); }
  // The thumb-side direction of a finger's middle segment (hand space).
  radial(f) { return this.bones.side(`${f}-mid`).negate(); }

  /* Find thumb angles (within the limits) that bring the thumb pad to target() (hand space).
     The fingers stay as they are. `avoid` adds a penalty; returns the pose with the thumb set. */
  solveThumb(target, { avoid = null, start = null } = {}) {
    const base = { ...this.pose };
    const keys = ['flex', 'abd', 'mcp', 'ip'];
    const lim = keys.map((k) => THUMB[k]);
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
    this.setPose(pose, { surface: false });
    return { pose, mm: +(this.thumbPad().distanceTo(target()) * 1000).toFixed(1) };
  }

  // Where a joint is, in hand space.
  at(name) { return this.bones.at[name].clone(); }

  // The hand as capsules in hand space (for collision checks).
  capsules() {
    const out = [];
    for (const f of [...FINGERS, 'thumb']) {
      const pts = Object.values(this.joints[f]).map((n) => this.at(n)), r = [...RADII[f], f === 'thumb' ? R_THUMB_TIP : RADII[f][2] * 0.97];
      for (let i = 0; i < 3; i++) out.push({ finger: f, seg: i, a: pts[i], b: pts[i + 1], ra: r[i], rb: r[i + 1] });
    }
    return out;
  }

  // The surface for the current pose (hand.js); kept while the pose stays the same.
  _rebuild() {
    const key = JSON.stringify(this.real); if (key === this.built) return;
    const S = this.hand.pose(this.real), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(S.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(S.normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(S.positions.length / 3 * 2), 2));
    g.setIndex(new THREE.BufferAttribute(S.faces, 1));
    this.mesh.geometry.dispose(); this.mesh.geometry = g; this.built = key;
  }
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
