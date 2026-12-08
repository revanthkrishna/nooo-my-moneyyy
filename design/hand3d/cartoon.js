/* A chunky cartoon hand, built in code (no model file), with joints that move like a real hand's.

   Look: the 3D emoji hands — smooth, even finger tubes (no bulges at the joints) that blend into a
   rounded palm, one plain sleeve; soft light, warm orange in the creases and towards the edges.
   The surface is one shape (a signed-distance field) turned into a mesh with marching cubes
   whenever the pose changes; the creases' shading (ambient occlusion) is worked out from the same
   field and stored in the mesh's vertex colours.

   Joints (right hand; back of the hand faces +Z, fingers point +Y, thumb on the −X side):
     fingers — knuckle (MCP): bends forward −25…90°, spreads ±18°
               middle (PIP): hinge 0…105°      tip (DIP): hinge 0…80° (follows PIP if not given)
     thumb   — base (CMC): bends across the palm −30…60°, swings out −10…70°
               middle (MCP): hinge −10…60°     tip (IP): hinge −20…85°
   A pose can only say how far each joint bends, so twisted or backwards fingers can't happen. */
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const deg = THREE.MathUtils.degToRad;
export const FINGERS = ['index', 'middle', 'ring', 'pinky'];
export const LIMITS = {
  mcp: [-25, 90], spread: [-18, 18], pip: [0, 105], dip: [0, 80],
  cmcFlex: [-35, 60], cmcAbd: [-25, 70], tmcp: [-10, 60], ip: [-20, 85],
  // wrist: bending towards the thumb side (radial) up to 20°, the little-finger side up to 35°;
  // flexing the palm forward up to 60°, back up to 50°
  wristDev: [-35, 20], wristFlex: [-60, 50],
};
const clampTo = (v, [a, b]) => Math.min(b, Math.max(a, v));

// Proportions (metres): chunky, cartoon-ish but hand-sized.
// Proportions follow the emoji hands: the palm about four finger-widths across, slim fingers that
// taper a little to round tips, a short little finger.
const PALM = { w: 0.08, wWrist: 0.062, len: 0.088, thick: 0.029, round: 0.014 };
const FINGER_DEF = {
  //        knuckle x, y,     fan°, lengths [prox, mid, tip],   radii [prox, mid, tip]
  index: { x: -0.0275, y: 0.083, fan: -6, len: [0.033, 0.021, 0.019], r: [0.0124, 0.0119, 0.0113] },
  middle: { x: -0.0092, y: 0.088, fan: -1.5, len: [0.036, 0.024, 0.020], r: [0.0129, 0.0122, 0.0116] },
  ring: { x: 0.0092, y: 0.085, fan: 3.5, len: [0.034, 0.022, 0.019], r: [0.0123, 0.0118, 0.0112] },
  pinky: { x: 0.0262, y: 0.077, fan: 9, len: [0.024, 0.015, 0.014], r: [0.0112, 0.0108, 0.0101] },
};
/* Thumb, as in the emoji: shorter than the fingers, thick at the base where it flows into the palm,
   tapering a little to a round tip as wide as its shaft. */
const THUMB_DEF = { base: new THREE.Vector3(-0.026, 0.024, -0.005), len: [0.033, 0.021, 0.019], r: [0.017, 0.0125, 0.0115], rTip: 0.0118 };
// for the grip in anim.js: the index finger's middle segment, and the thumb at the centre of its pad
// Rounding of the thumb's joints (m): this much per unit of sin(bend), at most THUMB_JOINT_ROUND_MAX;
// none when straight, so a straight thumb doesn't swell.
const THUMB_JOINT_ROUND = 0.05, THUMB_JOINT_ROUND_MAX = 0.018;
export const R_INDEX = FINGER_DEF.index.r[1], R_THUMB = (THUMB_DEF.r[2] + THUMB_DEF.rTip) / 2;

// Skin tones to choose from (emoji-style range, light → dark). The animation takes one by name.
export const SKIN_TONES = {
  // the default emoji yellow, then light → dark; base colours tuned so the lit hand, as rendered,
  // matches the reference emoji
  yellow: 0xffd02a,
  light: 0xe3dcca,
  'medium-light': 0xc9b399,
  medium: 0x9f7a63,
  'medium-dark': 0x6c5043,
  dark: 0x3d2d2a,
};
export const DEFAULT_SKIN = 'yellow';
export const SLEEVE = 0x0080c8, CUFF = 0xffffff; // sleeve blue matched to the reference as rendered
const skinColor = (s) => (typeof s === 'string' ? SKIN_TONES[s] ?? SKIN_TONES[DEFAULT_SKIN] : s);

// Signed distances.
function sdCapsule(p, a, b, ra, rb) {
  const pa = p.clone().sub(a), ba = b.clone().sub(a);
  const h = Math.min(1, Math.max(0, pa.dot(ba) / ba.dot(ba)));
  return pa.sub(ba.multiplyScalar(h)).length() - (ra + (rb - ra) * h);
}
function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export class CartoonHand {
  constructor({ sleeve = SLEEVE, cuff = CUFF, skin = DEFAULT_SKIN, resolution = 128 } = {}) {
    this.holder = new THREE.Group(); // place/turn the whole hand with this
    this.root = new THREE.Group(); // hand space: wrist at the origin
    this.holder.add(this.root);

    // Joint frames (the skeleton): plain groups; the surface is rebuilt from them.
    this.joints = {};
    for (const f of FINGERS) {
      const d = FINGER_DEF[f];
      const knuckle = new THREE.Group();
      knuckle.position.set(d.x, d.y, 0);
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
    this.box = 0.24; // edge of the cube the surface lives in (hand space, centred below)
    this.mc = new MarchingCubes(resolution, this.material, false, true, Math.round(90000 * (resolution / 84) ** 2));
    this.mc.isolation = 0;
    this.mc.scale.setScalar(this.box / 2);
    this.mc.position.set(-0.005, 0.075, -0.01);
    this.mc.castShadow = true;
    this.mc.receiveShadow = true;
    this.mc.frustumCulled = false;
    this.root.add(this.mc);

    // Sleeve down the forearm (−Y).
    const lathe = (pts, color) => {
      const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48),
        new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, sheen: 0.1, sheenColor: 0xffffff }));
      m.castShadow = true; m.receiveShadow = true;
      return m;
    };
    // profile of a solid band: bottom at y1, top at y0, radius r, top edge rounded by rr
    const band = (r, y0, y1, rr) => {
      const pts = [[0, y1], [r, y1]];
      for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push([r - rr + rr * Math.cos(a), y0 - rr + rr * Math.sin(a)]); }
      pts.push([0, y0]);
      return pts;
    };
    this.forearm = new THREE.Group();
    this.forearm.position.set(0, 0.004, -0.002);
    // one plain sleeve, starting just below the wrist
    const sleeveMesh = lathe(band(0.0365, -0.004, -0.36, 0.009), sleeve);
    sleeveMesh.scale.set(1, 1, 0.82);
    this.forearm.add(sleeveMesh);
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

  // Palm: a rounded box tapering to the wrist, plus the pad at the base of the thumb.
  _palm(p) {
    const y = Math.min(PALM.len, Math.max(0, p.y));
    const hw = (PALM.wWrist + (PALM.w - PALM.wWrist) * Math.min(1, y / (PALM.len * 0.55))) / 2;
    // the top edge follows the knuckles' arch (lower at the little finger, a bit lower at the index),
    // so there is no shelf above the outer knuckles
    const ux = Math.min(1, (p.x / hw) ** 2);
    const top = PALM.len - (p.x > 0 ? 0.012 : 0.006) * ux;
    const q = new THREE.Vector3(Math.abs(p.x) - hw + PALM.round, Math.abs(p.y - top / 2) - top / 2 + PALM.round, Math.abs(p.z) - PALM.thick / 2 + PALM.round * 0.9);
    const outside = new THREE.Vector3(Math.max(q.x, 0), Math.max(q.y, 0), Math.max(q.z, 0)).length();
    let d = outside + Math.min(Math.max(q.x, q.y, q.z), 0) - PALM.round;
    // the palm and the back of the hand dome a little (not flat slabs), so light rolls across them
    const u = p.x / hw, v = (p.y - PALM.len * 0.45) / (PALM.len * 0.6);
    d -= 0.005 * Math.max(0, 1 - u * u) * Math.max(0, 1 - v * v);
    // thenar pad
    const c = new THREE.Vector3(-0.022, 0.03, -0.008);
    const e = p.clone().sub(c).multiply(new THREE.Vector3(1 / 0.022, 1 / 0.032, 1 / 0.017));
    const de = (e.length() - 1) * 0.017;
    d = smin(d, de, 0.012);
    // wrist into the sleeve
    d = smin(d, sdCapsule(p, new THREE.Vector3(0, 0.01, -0.001), new THREE.Vector3(0, -0.012, -0.001), 0.025, 0.025), 0.014);
    return d;
  }

  _rebuild() {
    const caps = this.capsules();
    const knuckles = {};
    for (const f of FINGERS) knuckles[f] = this.at(this.joints[f].mcp);
    knuckles.thumb = this.at(this.joints.thumb.cmc);
    const chains = [...FINGERS, 'thumb'].map((f) => caps.filter((c) => c.finger === f));
    // how much to round each thumb joint: grows with the bend there (sin of the angle between segments)
    const thumbBlend = chains[4].slice(1).map((c, j) => {
      const prev = chains[4][j];
      const u = prev.b.clone().sub(prev.a).normalize(), v = c.b.clone().sub(c.a).normalize();
      return Math.min(THUMB_JOINT_ROUND_MAX, THUMB_JOINT_ROUND * u.cross(v).length());
    });
    // quick bounds per chain
    const bounds = chains.map((ch) => {
      const b = new THREE.Box3();
      for (const c of ch) { b.expandByPoint(c.a); b.expandByPoint(c.b); }
      return b.expandByScalar(0.016);
    });
    const palmBox = new THREE.Box3(new THREE.Vector3(-0.06, -0.02, -0.04), new THREE.Vector3(0.06, 0.105, 0.03));

    const mc = this.mc;
    mc.reset();
    const n = mc.size, half = n / 2, s = this.box / 2;
    const off = mc.position;
    const p = new THREE.Vector3();
    for (let z = 0; z < n; z++) {
      const pz = off.z + ((z - half) / half) * s;
      for (let y = 0; y < n; y++) {
        const py = off.y + ((y - half) / half) * s;
        for (let x = 0; x < n; x++) {
          const px = off.x + ((x - half) / half) * s;
          p.set(px, py, pz);
          let d = palmBox.distanceToPoint(p) > 0.01 ? 1 : this._palm(p);
          for (let i = 0; i < chains.length; i++) {
            if (bounds[i].distanceToPoint(p) > 0.012) continue;
            // the finger itself: a plain union of its segments — one even tube when straight, a round
            // knuckle outside and a clean crease inside when bent (blending them swells the joints)
            let df = Infinity;
            if (i < 4) for (const c of chains[i]) df = Math.min(df, sdCapsule(p, c.a, c.b, c.ra, c.rb));
            // the thumb: its joints blended by how far each is bent — straight, it stays one even tube
            // (no swelling); bent, the joint rounds over instead of showing a crease and a step
            else chains[i].forEach((c, j) => { df = smin(df, sdCapsule(p, c.a, c.b, c.ra, c.rb), j ? thumbBlend[j - 1] : 0); });
            // blended into the palm only near its knuckle, so neighbouring fingers stay apart
            const f = i < 4 ? FINGERS[i] : 'thumb';
            // (the thumb over a wider area: a broad web into the palm, not a neck)
            const near = Math.max(0, 1 - p.distanceTo(knuckles[f]) / (f === 'thumb' ? 0.05 : 0.022));
            d = smin(d, df, (f === 'thumb' ? 0.02 : 0.014) * near);
          }
          mc.field[x + y * n + z * n * n] = -d * 400; // inside > 0
        }
      }
    }
    this._occlusion();
    mc.update();
  }

  /* Ambient occlusion from the distance field, into the vertex colours: for each grid point at the
     surface, step out along the normal; where other parts of the hand come closer than the step
     (between fingers, in the fist, where the thumb meets the palm) the surface gets darker and warmer. */
  _occlusion() {
    const mc = this.mc, n = mc.size, n2 = n * n, F = mc.field;
    const h = this.box / n; // grid spacing (m)
    const D = (i) => -F[i] / 400; // distance (m)
    const sample = (gx, gy, gz) => { // trilinear, in grid units; outside the grid: far away
      if (gx < 0 || gy < 0 || gz < 0 || gx >= n - 1 || gy >= n - 1 || gz >= n - 1) return 1;
      const x0 = gx | 0, y0 = gy | 0, z0 = gz | 0, fx = gx - x0, fy = gy - y0, fz = gz - z0;
      const i = x0 + y0 * n + z0 * n2;
      const l = (a, b, t) => a + (b - a) * t;
      return l(l(l(D(i), D(i + 1), fx), l(D(i + n), D(i + n + 1), fx), fy),
        l(l(D(i + n2), D(i + n2 + 1), fx), l(D(i + n2 + n), D(i + n2 + n + 1), fx), fy), fz);
    };
    const STEPS = [0.003, 0.006, 0.010, 0.015, 0.021]; // m out along the normal
    const W = [1, 0.85, 0.7, 0.55, 0.4];
    const norm = STEPS.reduce((s, d, k) => s + d * W[k], 0);
    const pal = mc.palette;
    const [cr, cg, cb] = CREASE;
    for (let z = 1; z < n - 1; z++) for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
      const i = x + y * n + z * n2;
      const d = D(i);
      if (Math.abs(d) > 2 * h) { pal[i * 3] = pal[i * 3 + 1] = pal[i * 3 + 2] = 1; continue; }
      let nx = D(i + 1) - D(i - 1), ny = D(i + n) - D(i - n), nz = D(i + n2) - D(i - n2);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      let occ = 0;
      for (let k = 0; k < STEPS.length; k++) {
        const t = STEPS[k] - d; // from the surface point below this grid point
        const got = sample(x + (nx * t) / h, y + (ny * t) / h, z + (nz * t) / h);
        occ += W[k] * Math.max(0, STEPS[k] - got);
      }
      const ao = Math.max(0, 1 - 1.3 * (occ / norm)); // 1 open … 0 shut in
      const a = ao * ao * (3 - 2 * ao);
      pal[i * 3] = cr + (1 - cr) * a;
      pal[i * 3 + 1] = cg + (1 - cg) * a;
      pal[i * 3 + 2] = cb + (1 - cb) * a;
    }
  }
}

// Colour of the deepest creases, as a multiplier of the skin colour (linear): a warm red-orange.
const CREASE = [0.9, 0.55, 0.3];
// …and of the edges turning away from the viewer, as in the references: the yellow deepens to orange.
const EDGE = new THREE.Color(0.95, 0.56, 0.22);
// …and of the parts in shade: they stay a saturated orange rather than going grey-brown.
const SHADE = new THREE.Color(1.08, 0.86, 0.62);

/* Skin: soft and satin, no glossy coat. The colour deepens and warms at the edges that turn away
   from the viewer (a little like light through skin), and in the creases (vertex colours). */
function skinMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, specularIntensity: 0.3, vertexColors: true });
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
