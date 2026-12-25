/* The hand: the sculpted emoji hand (hand-mesh.js) on a real hand's joints (hand-rig.js).

   createHand().pose(p) → positions, a right hand in metres: fingers +y, back of the hand +z, thumb −x.
   p: { index|middle|ring|pinky: { mcp, pip, dip, spread, twist }, thumb: { flex, abd, mcp, ip } }, degrees.
   Fingers hinge at the knuckle (mcp), middle joint (pip) and end joint (dip, by default ⅔ of pip, as the
   tendon couples them). spread leans the finger sideways, + away from the thumb. The thumb is in thumb.js.
   There is one hand: every pose has the same bones, thickness, palm and wrist. Only joints move. */
import * as THREE from 'three';
import { POINTS, FACES } from './hand-mesh.js';
import { JOINTS, BONES, WEIGHTS as HOLD } from './hand-rig.js';
import { createThumb, FLESH, melt, share as shown } from './thumb.js';
import { near as nearTo, skin as grow } from './surface.js';

const V = (a) => new THREE.Vector3(...a), Q = () => new THREE.Quaternion(), rad = THREE.MathUtils.degToRad;
const PAD = V([0.55, -0.2, -0.8]); // where the open hand's thumb pad faces
const X = V([1, 0, 0]), Z = V([0, 0, 1]);
const bend = (deg) => Q().setFromAxisAngle(X, -rad(deg));
const frame = (x, y) => { const b = y.clone().normalize(), a = x.clone().addScaledVector(b, -x.dot(b)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b))); };
const padFrame = (pad, y) => frame(pad.clone().cross(y), y);
const HELD = [0.002, 0.034], WEBAMT = 1, WEBR = [0.016, 0.036];
// the sculpture's proportions, adjusted: metres longer, share wider at the heel, how softly (mm) its corner is rounded; share slimmer at the thumb's base, metres longer there
const PALM = { long: 0.006, heel: 0.045, round: 9 }, THUMB = { slim: 0.21, reach: 0.004 };
const FINGER_LONG = 1.242; // the four fingers' bones against the sculpture's
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

export function createHand({ sculpted = false } = {}) {
  const J = Object.fromEntries(Object.entries(JOINTS).map(([k, p]) => [k, V(p)]));
  const rest = {}, count = POINTS.length / 3, n = BONES.length;
  // the thumb starts above the wrist: below its first joint the skin belongs to the arm, whatever the thumb does
  const WEIGHTS = Float32Array.from(HOLD), palmBone = BONES.indexOf('palm');
  for (let i = 0; i < count; i++) { const k = THREE.MathUtils.smoothstep(POINTS[i * 3 + 1], ...HELD); for (let b = 0; b < n; b++) if (BONES[b].startsWith('thumb')) { const w = WEIGHTS[i * n + b]; WEIGHTS[i * n + b] = w * k; WEIGHTS[i * n + palmBone] += w * (1 - k); } }
  const own = (i, f) => { let w = 0; for (let b = 0; b < n; b++) if (BONES[b].startsWith(f)) w += WEIGHTS[i * n + b]; return w / 255; };
  const PARTS = ['thumb', ...FINGERS], share = Object.fromEntries(PARTS.map((f) => [f, Float32Array.from({ length: count }, (_, i) => own(i, f))]));
  const P0 = Float32Array.from(POINTS);
  const nb = Array.from({ length: count }, () => new Set()); for (let i = 0; i < FACES.length; i += 3) for (let k = 0; k < 3; k++) { nb[FACES[i + k]].add(FACES[i + (k + 1) % 3]).add(FACES[i + (k + 2) % 3]); }
  const start = new Uint32Array(count + 1), list = []; nb.forEach((s, i) => { list.push(...s); start[i + 1] = list.length; }); const near = Uint32Array.from(list);
  const relax = (src, times) => { let a = Float32Array.from(src), b = new Float32Array(src.length); for (let it = 0; it < times; it++) { for (let i = 0; i < count; i++) { let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1]; for (let k = s; k < e; k++) { const j = near[k] * 3; x += a[j]; y += a[j + 1]; z += a[j + 2]; } const d = e - s, o = i * 3; b[o] = a[o] * 0.4 + 0.6 * x / d; b[o + 1] = a[o + 1] * 0.4 + 0.6 * y / d; b[o + 2] = a[o + 2] * 0.4 + 0.6 * z / d; } [a, b] = [b, a]; } return a; };
  for (const f of FINGERS) { const c = ['prox', 'mid', 'dist', 'tip'].map((s) => J[`${f}-${s}`]); ['prox', 'mid', 'dist'].forEach((s, i) => { rest[`${f}-${s}`] = frame(X, c[i + 1].clone().sub(c[i])); }); }
  {
    const c = ['meta', 'prox', 'dist', 'tip'].map((s) => J[`thumb-${s}`]);
    ['meta', 'prox', 'dist'].forEach((s, i) => { rest[`thumb-${s}`] = padFrame(PAD, c[i + 1].clone().sub(c[i])); });
  }
  const G = {}, I = { q: Q(), p: V([0, 0, 0]) };
  const put = (name, parent, target) => { const g = G[parent] || I, q = target.clone().multiply(rest[name].clone().invert()), at = J[name].clone().applyQuaternion(g.q).add(g.p); G[name] = { q, p: at.sub(J[name].clone().applyQuaternion(q)) }; };
  const out = new Float32Array(POINTS.length);

  const soften = (P, mask, amt, times, keep) => { const B = new Float32Array(P.length); for (let it = 0; it < times; it++) { B.set(P); for (let i = 0; i < count; i++) { const w = mask[i] * amt; if (w < 0.005) continue; const f = w * (keep && it % 2 ? -0.625 : 0.6); let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1], o = i * 3, d = e - s; for (let k = s; k < e; k++) { const j = near[k] * 3; x += B[j]; y += B[j + 1]; z += B[j + 2]; } P[o] += (x / d - B[o]) * f; P[o + 1] += (y / d - B[o + 1]) * f; P[o + 2] += (z / d - B[o + 2]) * f; } } return P; };
  { // the generated skin has faint ripples: iron them out without shrinking anything
    const N = 40, b = new Float32Array(P0.length);
    for (let it = 0; it < N * 2; it++) { const f = it % 2 ? -0.63 : 0.6; b.set(P0); for (let i = 0; i < count; i++) { let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1], o = i * 3, d = e - s; for (let k = s; k < e; k++) { const j = near[k] * 3; x += b[j]; y += b[j + 1]; z += b[j + 2]; } P0[o] += (x / d - b[o]) * f; P0[o + 1] += (y / d - b[o + 1]) * f; P0[o + 2] += (z / d - b[o + 2]) * f; } }
  }
  soften(P0, Float32Array.from({ length: count }, (_, i) => 1 - THREE.MathUtils.smoothstep(FINGERS.reduce((a, f) => Math.max(a, share[f][i]), 0), 0.1, 0.5)), 1, 24);
  // the generated fingers wobble a little along their length: make each an even tube with a smooth outline
  for (const f of PARTS) {
    const o = J[`${f}-prox`], ax = J[`${f}-tip`].clone().sub(o).normalize(), sx = f === 'thumb' ? V([0, 0, 1]) : V([1, 0, 0]);
    const u = sx.addScaledVector(ax, -sx.dot(ax)).normalize(), w = u.clone().cross(ax), p = V([0, 0, 0]), pts = [], STEP = 0.0015, WIDE = f === 'thumb' ? 0.006 : 0.007;
    for (let i = 0; i < count; i++) { if (share[f][i] < 0.6) continue; p.fromArray(P0, i * 3).sub(o); const t = p.dot(ax); if (t > 0.004) pts.push([i, t, p.dot(u), p.dot(w)]); }
    const end = Math.max(...pts.map((q) => q[1])), from = f === 'thumb' ? 0.012 : 0.026, stop = end - 0.0125, bins = [];
    for (let t = from - 0.006; t <= stop; t += STEP) { // the outline's middle and half-widths here
      let [x0, x1, y0, y1] = [1, -1, 1, -1]; for (const q of pts) if (Math.abs(q[1] - t) < 0.0016) { x0 = Math.min(x0, q[2]); x1 = Math.max(x1, q[2]); y0 = Math.min(y0, q[3]); y1 = Math.max(y1, q[3]); }
      bins.push([t, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2]);
    }
    const line = (t, c) => { // smooth, straight on past both ends
      let [S, Sx, Sxx, Sy, Sxy] = [0, 0, 0, 0, 0]; for (const b of bins) { const g = Math.exp(-(((b[0] - t) / WIDE) ** 2)), x = b[0] - t; S += g; Sx += g * x; Sxx += g * x * x; Sy += g * b[c]; Sxy += g * x * b[c]; }
      const D = S * Sxx - Sx * Sx; return (Sy * Sxx - Sxy * Sx) / D; };
    const R = Math.max(line(stop, 3), line(stop, 4)), capAt = end - R * (f === 'thumb' ? 1.3 : 1.2);
    for (const [i, t, x, y] of pts) {
      const k = THREE.MathUtils.smoothstep(t, from - 0.006, from + 0.008) * Math.min(1, (share[f][i] - 0.6) / 0.3); if (k <= 0) continue;
      const s0 = Math.min(t, capAt), cx = line(s0, 1), cy = line(s0, 2), rx = line(s0, 3), ry = line(s0, 4); let nx = (x - cx) / rx, ny = (y - cy) / ry, nt = 0;
      if (t > capAt) nt = (t - capAt) / (end - capAt);
      const l = Math.hypot(nx, ny, nt) || 1; nx /= l; ny /= l; nt /= l;
      const T = t > capAt ? capAt + nt * (end - capAt) : t, amt = k * (f === 'thumb' ? 0.75 : 1);
      p.copy(o).addScaledVector(ax, t + (T - t) * amt).addScaledVector(u, x + (cx + nx * rx - x) * amt).addScaledVector(w, y + (cy + ny * ry - y) * amt).toArray(P0, i * 3);
    }
  }
  { // proportions: a slightly longer palm with a squarer heel, and a thumb that leaves it on a slimmer, longer base
    const S = THREE.MathUtils.smoothstep, ramp = (y) => PALM.long * THREE.MathUtils.lerp(THREE.MathUtils.clamp((y - 0.012) / 0.05, 0, 1), S(y, 0.012, 0.062), 0.5);
    const bones = ['meta', 'prox', 'dist'].map((k) => BONES.indexOf(`thumb-${k}`)), m = J['thumb-meta'].clone(), o = J['thumb-prox'].clone(), ax = J['thumb-tip'].clone().sub(o).normalize(), low = o.clone().sub(m).normalize();
    const p = V([0, 0, 0]), v = V([0, 0, 0]), lift = ramp(o.y), reach = (t) => THUMB.reach * S(t, -0.004, 0.02);
    for (let i = 0; i < count; i++) {
      p.fromArray(P0, i * 3); const y = p.y, [a, b, c] = bones.map((k) => WEIGHTS[i * n + k] / 255), th = a + b + c, held = bones.reduce((q, k) => q + HOLD[i * n + k], 0) / 255, rigid = b + c;
      const t = v.copy(p).sub(o).dot(ax), line = t > 0 ? ax : low; v.addScaledVector(line, -v.dot(line));
      // slimmer round the thumb's own bones, from the wrist to a little past its knuckle
      p.addScaledVector(v, -THUMB.slim * held * S(t, -0.052, -0.03) * (1 - S(t, 0.006, 0.028)));
      p.x += (p.x - 0.004) * PALM.heel * (p.x > 0.004 ? 1 : 0.3) * (1 - th) * Math.exp(-(((y - 0.012) / 0.022) ** 2));
      p.y += (1 - rigid) * ramp(y) + rigid * lift; p.addScaledVector(ax, rigid * reach(t)).toArray(P0, i * 3);
    }
    for (const f of FINGERS) for (const s of ['prox', 'mid', 'dist', 'tip']) J[`${f}-${s}`].y += PALM.long;
    for (const s of ['prox', 'dist', 'tip']) { const q = J[`thumb-${s}`], t = q.clone().sub(o).dot(ax); q.y += lift; if (s !== 'prox') q.addScaledVector(ax, reach(t)); }
  }
  // longer fingers: every bone grows by the same share, so the joints keep their places along the finger; thickness and the round tip stay
  { const p = V([0, 0, 0]), move = new Float32Array(P0.length);
    for (const f of FINGERS) {
      const o = J[`${f}-prox`], ax = J[`${f}-tip`].clone().sub(o), len = ax.length(); ax.normalize();
      const grow = (t) => (FINGER_LONG - 1) * THREE.MathUtils.clamp(t, 0, len);
      for (let i = 0; i < count; i++) { const w = share[f][i]; if (!w) continue; const d = w * grow(p.fromArray(P0, i * 3).sub(o).dot(ax)); move[i * 3] += ax.x * d; move[i * 3 + 1] += ax.y * d; move[i * 3 + 2] += ax.z * d; }
      for (const s of ['mid', 'dist', 'tip']) { const q = J[`${f}-${s}`]; q.sub(o).multiplyScalar(FINGER_LONG).add(o); }
    }
    for (let i = 0; i < move.length; i++) P0[i] += move[i]; }
  // the palm's outline, slice by slice, for drawing a wrist out of its rounded end
  const Y0 = 0.012; let yMin = 1; for (let i = 0; i < count; i++) yMin = Math.min(yMin, P0[i * 3 + 1]);
  const slice = Array.from({ length: 12 }, () => [1, -1, 1, -1]); const sl = (y) => THREE.MathUtils.clamp((Y0 - y) / (Y0 - yMin) * 11, 0, 11);
  for (let i = 0; i < count; i++) { const y = P0[i * 3 + 1]; if (y > Y0 + 0.002) continue; const m = slice[Math.round(sl(y))]; m[0] = Math.min(m[0], P0[i * 3]); m[1] = Math.max(m[1], P0[i * 3]); m[2] = Math.min(m[2], P0[i * 3 + 2]); m[3] = Math.max(m[3], P0[i * 3 + 2]); }
  function wrist(p, w) { // w: { len, x, z (half-widths), at } in metres
    const u = sl(p.y), a = slice[Math.floor(u)], b = slice[Math.ceil(u)], m = a.map((q, k) => q + (b[k] - q) * (u % 1)), v = u / 11, k = THREE.MathUtils.smoothstep(v, 0, 0.4);
    const cx = (m[0] + m[1]) / 2, cz = (m[2] + m[3]) / 2, ex = (p.x - cx) / ((m[1] - m[0]) / 2), ez = (p.z - cz) / ((m[3] - m[2]) / 2);
    const r = 1 + 0.05 * v;
    p.x += (w.at + ex * w.x * r - p.x) * k; p.z += (cz * 0.5 - 0.004 + ez * w.z * r - p.z) * k; p.y -= w.len * v * v * (3 - 2 * v) + 0; return p;
  }
  const WRISTY = Float32Array.from({ length: count }, (_, i) => THREE.MathUtils.smoothstep(Y0 - P0[i * 3 + 1], -0.012, 0.004));
  // the hand itself: the sculpture with its wrist
  const WRIST = { len: 0.042, x: 0.0315, z: 0.0225, at: 0 }, base = Float32Array.from(P0), J0 = J;
  { const a = V([0, 0, 0]); for (let i = 0; i < count; i++) { a.fromArray(P0, i * 3); if (a.y < Y0) wrist(a, WRIST).toArray(base, i * 3); } soften(base, WRISTY, 1, 24); }
  { // round the heel: the outline on the little finger's side runs from the palm to the wrist in one soft curve
    const STEP = 0.001, LOW = -0.06, wide = new Float32Array(150).fill(-1), S = THREE.MathUtils.smoothstep;
    for (let i = 0; i < count; i++) for (const k of [-1, 0, 1]) { const r = Math.round((base[i * 3 + 1] - LOW) / STEP) + k; if (r >= 0 && r < 150) wide[r] = Math.max(wide[r], base[i * 3]); }
    const soft = wide.map((w, r) => { let a = 0, b = 0; for (let k = -36; k <= 36; k++) { const q = wide[r + k]; if (!(q > 0)) continue; const g = Math.exp(-((k / PALM.round) ** 2) / 2); a += g * q; b += g; } return b ? a / b : w; });
    for (let i = 0; i < count; i++) { const x = base[i * 3], y = base[i * 3 + 1]; if (x <= 0) continue; const f = (y - LOW) / STEP, r = Math.min(148, Math.max(0, Math.floor(f))), t = f - r; if (!(wide[r] > 0 && wide[r + 1] > 0)) continue;
      const to = (soft[r] * (1 - t) + soft[r + 1] * t) / (wide[r] * (1 - t) + wide[r + 1] * t), k = S(y, -0.045, -0.03) * (1 - S(y, 0.045, 0.07)) * S(x, 0, 0.02); base[i * 3] = x * (1 + (to - 1) * k); }
  }

  function solve(pose) {
    G.palm = I;
    for (const f of FINGERS) {
      const p = pose[f] || {}, pip = p.pip || 0, r = rest[`${f}-prox`];
      const lean = p.spread === undefined ? r.clone() : Q().setFromAxisAngle(Z, -rad(p.spread));
      let q = lean.multiply(bend(p.mcp || 0)).multiply(Q().setFromAxisAngle(V([0, 1, 0]), rad(p.twist || 0))); put(`${f}-prox`, 'palm', q);
      q = q.clone().multiply(bend(pip)); put(`${f}-mid`, `${f}-prox`, q);
      q = q.clone().multiply(bend(p.dip ?? pip * 0.66)); put(`${f}-dist`, `${f}-mid`, q);
    }
    const t = pose.thumb || {}, r = rest['thumb-meta'], a = V([0, 1, 0]).applyQuaternion(r), d = t.dir ? V(t.dir).normalize() : a.clone();
    let q = padFrame(t.pad ? V(t.pad) : PAD, d); put('thumb-meta', 'palm', q);
    const rel = (x, y, deg) => rest[x].clone().invert().multiply(rest[y]).multiply(bend(deg));
    q = q.clone().multiply(rel('thumb-meta', 'thumb-prox', t.mcp || 0)); put('thumb-prox', 'thumb-meta', q);
    q = q.clone().multiply(rel('thumb-prox', 'thumb-dist', t.ip || 0)); put('thumb-dist', 'thumb-prox', q);
    return G;
  }
  const at = (name) => { const [f, s] = name.split('-'), g = G[s === 'tip' ? `${f}-dist` : name] || I; return J[name].clone().applyQuaternion(g.q).add(g.p); };

  const PARENT = {}, SIGN = {}; // the short way round from each bone to the next
  for (const f of FINGERS) Object.assign(PARENT, { [`${f}-prox`]: 'palm', [`${f}-mid`]: `${f}-prox`, [`${f}-dist`]: `${f}-mid` });
  Object.assign(PARENT, { 'thumb-meta': 'palm', 'thumb-prox': 'thumb-meta', 'thumb-dist': 'thumb-prox' });
  // dual quaternions: the skin rolls round a joint and keeps its thickness
  function skin() {
    const R = BONES.map((b) => { const { q, p } = G[b], up = SIGN[PARENT[b]], s = !up || up.q.dot(q) * up.s > 0 ? 1 : -1, [x, y, z, w] = [q.x * s, q.y * s, q.z * s, q.w * s]; return [x, y, z, w, (p.x * w + p.y * z - p.z * y) / 2, (p.y * w + p.z * x - p.x * z) / 2, (p.z * w + p.x * y - p.y * x) / 2, -(p.x * x + p.y * y + p.z * z) / 2, SIGN[b] = { q, s }].slice(0, 8); });
    for (let i = 0; i < count; i++) {
      const d = [0, 0, 0, 0, 0, 0, 0, 0];
      for (let b = 0; b < n; b++) { const w = WEIGHTS[i * n + b]; if (w) for (let c = 0; c < 8; c++) d[c] += w * R[b][c]; }
      const l = Math.hypot(d[0], d[1], d[2], d[3]); for (let c = 0; c < 8; c++) d[c] /= l;
      const [x, y, z, w, a, b, c, e] = d, px = base[i * 3], py = base[i * 3 + 1], pz = base[i * 3 + 2];
      const tx = 2 * (w * a - e * x + y * c - z * b), ty = 2 * (w * b - e * y + z * a - x * c), tz = 2 * (w * c - e * z + x * b - y * a);
      const ux = 2 * (y * pz - z * py), uy = 2 * (z * px - x * pz), uz = 2 * (x * py - y * px);
      out[i * 3] = px + w * ux + y * uz - z * uy + tx; out[i * 3 + 1] = py + w * uy + z * ux - x * uz + ty; out[i * 3 + 2] = pz + w * uz + x * uy - y * ux + tz;
    }
    return soften(WHOLE ? web(mush(out)) : mush(out), SMOOTH, 1, 120, true);
  }
  // creases the bones leave are smoothed away, then the open hand's own relief is put back
  const frameAt = (P, i, m) => { const k1 = near[start[i]] * 3, o = i * 3; a1.set(P[k1] - P[o], P[k1 + 1] - P[o + 1], P[k1 + 2] - P[o + 2]); nrm.fromArray(N0, o); a1.addScaledVector(nrm, -a1.dot(nrm)).normalize(); a2.crossVectors(nrm, a1); return m.makeBasis(a1, a2, nrm); };
  const a1 = V([0, 0, 0]), a2 = V([0, 0, 0]), nrm = V([0, 0, 0]), m1 = new THREE.Matrix4(), d0 = V([0, 0, 0]); let N0;
  const normalsOf = (P) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(FACES), 1)); g.computeVertexNormals(); return g.attributes.normal.array; };
  const MUSH = 40; let WHOLE = true;
  function mush(P) {
    const s0 = relax(base, MUSH), s1 = relax(P, MUSH), D = new Float32Array(P.length);
    N0 = normalsOf(s0); for (let i = 0; i < count; i++) { frameAt(s0, i, m1).transpose(); d0.set(base[i * 3] - s0[i * 3], base[i * 3 + 1] - s0[i * 3 + 1], base[i * 3 + 2] - s0[i * 3 + 2]).applyMatrix4(m1).toArray(D, i * 3); }
    N0 = normalsOf(s1); for (let i = 0; i < count; i++) { d0.fromArray(D, i * 3).applyMatrix4(frameAt(s1, i, m1)); P[i * 3] = s1[i * 3] + d0.x; P[i * 3 + 1] = s1[i * 3 + 1] + d0.y; P[i * 3 + 2] = s1[i * 3 + 2] + d0.z; }
    return P;
  }
  // the skin between the thumb and the index finger is stretched, not folded: draw it taut as the thumb crosses the palm,
  // and the ball of the thumb swells into the palm without a ridge
  const WEB = (() => { const c = J0['index-prox'].clone().lerp(J0['thumb-prox'], 0.42).add(V([-0.004, 0, 0])), p = V([0, 0, 0]); return Float32Array.from({ length: count }, (_, i) => { p.fromArray(P0, i * 3); return 1 - THREE.MathUtils.smoothstep(p.distanceTo(c), WEBR[0], WEBR[1]); }); })();
  const SMOOTH = Float32Array.from({ length: count }, (_, i) => 1 - THREE.MathUtils.smoothstep(FINGERS.reduce((a, f) => Math.max(a, share[f][i]), 0), 0.3, 0.8));
  const BALL = (() => { const m = V([0, 0.022, -0.02]), p = V([0, 0, 0]); return Float32Array.from({ length: count }, (_, i) => { p.fromArray(base, i * 3); return (1 - THREE.MathUtils.smoothstep(p.distanceTo(m), 0.016, 0.044)) * THREE.MathUtils.smoothstep(-p.z, 0, 0.008); }); })();
  // the thumb's root, all the way round: the skin there slides, so a moving thumb leaves no corner
  const ROOT = (() => { const c = J['thumb-meta'].clone().lerp(J['thumb-prox'], 0.35), p = V([0, 0, 0]); return Float32Array.from({ length: count }, (_, i) => { p.fromArray(base, i * 3); return (1 - THREE.MathUtils.smoothstep(p.distanceTo(c), 0.012, 0.036)); }); })();
  function web(P) {
    const a = V([0, 1, 0]).applyQuaternion(rest['thumb-meta']), amt = THREE.MathUtils.clamp(a.angleTo(a.clone().applyQuaternion(G['thumb-meta'].q)) / 0.6, 0, 1) * WEBAMT;
    if (amt < 0.02) return P;
    let A = Float32Array.from(P); const B = new Float32Array(P.length);
    for (let it = 0; it < 700; it++) { B.set(A); for (let i = 0; i < count; i++) { const w = WEB[i] * amt; if (w < 0.004) continue; let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1], o = i * 3; for (let k = s; k < e; k++) { const j = near[k] * 3; x += A[j]; y += A[j + 1]; z += A[j + 2]; } const d = e - s, f = (it % 2 ? -0.625 : 0.6) * w; B[o] += (x / d - A[o]) * f; B[o + 1] += (y / d - A[o + 1]) * f; B[o + 2] += (z / d - A[o + 2]) * f; } A.set(B); }
    P.set(A); soften(P, ROOT, amt, 60); return soften(P, BALL, amt, 260);
  }
  // shading directions for a set of positions, averaged a little so faint ripples in the skin don't show
  function normals(P) { const N = relax(normalsOf(P), 10); for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N; }
  if (sculpted) return { normals, count, faces: FACES, joints: J, at, pose: (p) => { solve(p); return skin(); } }; // as first sculpted, thumb and all

  // the thumb comes off, the hole closes like a drumskin, and what is left follows the palm and fingers only
  const thumbs = BONES.map((b, k) => (b.startsWith('thumb') ? k : -1)).filter((k) => k >= 0);
  const wasThumb = Uint8Array.from({ length: count }, (_, i) => (thumbs.reduce((a, k) => a + HOLD[i * n + k], 0) / 255 > 0.16 && base[i * 3 + 1] > 0.002 ? 1 : 0));
  for (let i = 0; i < count; i++) for (const k of thumbs) { WEIGHTS[i * n + palmBone] += WEIGHTS[i * n + k]; WEIGHTS[i * n + k] = 0; }
  for (let it = 0; it < 4000; it++) for (let i = 0; i < count; i++) { if (!wasThumb[i]) continue; let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1], o = i * 3, d = e - s; for (let k = s; k < e; k++) { const j = near[k] * 3; x += base[j]; y += base[j + 1]; z += base[j + 2]; } base[o] += (x / d - base[o]) * 1.6; base[o + 1] += (y / d - base[o + 1]) * 1.6; base[o + 2] += (z / d - base[o + 2]) * 1.6; }
  soften(base, Float32Array.from(wasThumb), 1, 10);
  const thumb = createThumb(J), upper = Float32Array.from({ length: count }, (_, i) => { let w = 0; for (let b = 0; b < n; b++) if (/-(mid|dist)$/.test(BONES[b]) && !BONES[b].startsWith('thumb')) w += WEIGHTS[i * n + b]; return Math.min(1, w / 255); });
  const PALM_FACES = []; for (let i = 0; i < FACES.length; i += 3) if (upper[FACES[i]] + upper[FACES[i + 1]] + upper[FACES[i + 2]] < 1.5) PALM_FACES.push(FACES[i], FACES[i + 1], FACES[i + 2]); // the thumb melts into these, and only rests on the rest
  function bare(p) { solve({ ...p, thumb: undefined }); WHOLE = false; const P = skin(), N = normals(P); return { positions: P, normals: N, ...nearTo(P, N, PALM_FACES, upper) }; }

  function pose(p) {
    const b = bare(p), t = thumb.flesh(p.thumb), S = THREE.MathUtils.smoothstep, FAR = 0.03;
    // soft where the thumb grows out of the palm, a crease where it rests on something
    const soft = (q) => THREE.MathUtils.lerp(t.soft(q), 0.0012, S(b.hit.extra, 0, 0.45));
    const palmAt = (q) => { const d = b.distance(q, FAR); return b.hit.extra > 0.35 ? Math.abs(d) : d; }; // past the palm's edge there is no inside
    const field = (q) => { const a = t.at(q); if (a > FAR) return a; return melt(palmAt(q), a, soft(q)); };
    const s = t.solved, pts = [s.K, s.I, s.E, J['thumb-meta'], J['index-prox'], V([0, 0.02, -0.01])], lo = [0, 1, 2].map((c) => Math.min(...pts.map((q) => q.getComponent(c))) - 0.024), hi = [0, 1, 2].map((c) => Math.max(...pts.map((q) => q.getComponent(c))) + 0.024);
    lo[1] -= 0.024; // the join to the wrist is wide
    const g = grow(field, lo, hi), G = g.positions, m = G.length / 3, NG = new Float32Array(G.length), keep = new Uint8Array(m), q = V([0, 0, 0]), g1 = V([0, 0, 0]), e = 0.0004;
    for (let i = 0; i < m; i++) {
      q.fromArray(G, i * 3); let w = 0;
      for (let it = 0; it < 3; it++) { // settle on the exact surface; its direction is the two shapes' blended
        const a = t.at(q), d = palmAt(q), k = soft(q); w = shown(d, a, k);
        const c = ['x', 'y', 'z'].map((ax) => { q[ax] += e; const u = t.at(q); q[ax] -= 2 * e; const v = t.at(q); q[ax] += e; return (u - v) / (2 * e); });
        g1.set(...c).multiplyScalar(w).addScaledVector(b.hit.normal, 1 - w); const l = g1.length() || 1; g1.divideScalar(l); if (it < 2) q.addScaledVector(g1, -THREE.MathUtils.clamp(melt(d, a, k), -0.001, 0.001));
      }
      q.addScaledVector(g1, -0.00015 * (1 - S(w, 0, 0.03))).toArray(G, i * 3); g1.toArray(NG, i * 3); keep[i] = w > 0.0005 ? 1 : 0;
    }
    // tuck the old skin under the new where they overlap
    for (let i = 0; i < count; i++) { if (upper[i] > 0.5) continue; q.fromArray(b.positions, i * 3); const a = t.at(q); if (a > 0.016) continue; b.hit.extra = upper[i]; const w = S(shown(0, a, soft(q)), 0.02, 0.12); if (w) for (let c = 0; c < 3; c++) b.positions[i * 3 + c] -= b.normals[i * 3 + c] * 0.0005 * w; }
    const F = []; for (let i = 0; i < g.faces.length; i += 3) if (keep[g.faces[i]] || keep[g.faces[i + 1]] || keep[g.faces[i + 2]]) F.push(g.faces[i] + count, g.faces[i + 1] + count, g.faces[i + 2] + count);
    const join = (A, B) => { const o = new Float32Array(A.length + B.length); o.set(A); o.set(B, A.length); return o; };
    const spots = { 'thumb-meta': J['thumb-meta'], 'thumb-prox': s.K, 'thumb-dist': s.I, 'thumb-tip': s.E };
    return { positions: join(b.positions, G), normals: join(b.normals, NG), faces: Uint32Array.from([...FACES, ...F]), at: (name) => spots[name] || at(name) };
  }
  // just the joints, quickly, for working out grips: at(name) → where it is, side(name) → its bone's sideways axis (away from the thumb)
  function bones(p) {
    solve({ ...p, thumb: undefined }); const s = thumb.solve(p.thumb), T = { 'thumb-meta': J['thumb-meta'], 'thumb-prox': s.K, 'thumb-dist': s.I, 'thumb-tip': s.E }, all = {};
    for (const f of FINGERS) for (const k of ['prox', 'mid', 'dist', 'tip']) all[`${f}-${k}`] = at(`${f}-${k}`);
    Object.assign(all, T); return { at: all, side: (name) => X.clone().applyQuaternion(rest[name]).applyQuaternion(G[name].q) };
  }
  return { joints: J, wasThumb, bare, pose, bones };
}
