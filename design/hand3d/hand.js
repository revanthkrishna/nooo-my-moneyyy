/* The hand: the sculpted emoji hand (hand-mesh.js) on a real hand's joints (hand-rig.js).

   createHand().pose(p) → positions, a right hand in metres: fingers +y, back of the hand +z, thumb −x.
   p: { index|middle|ring|pinky: { mcp, pip, dip, spread, twist }, thumb: { dir, pad, mcp, ip } }, degrees.
   Fingers hinge at the knuckle (mcp), middle joint (pip) and end joint (dip, by default ⅔ of pip, as the
   tendon couples them). spread leans the finger sideways, + away from the thumb. The thumb's hand-bone
   points along dir, its pad faces pad; its two visible joints only hinge, towards the pad.
   There is one hand: every pose has the same bones, thickness, palm and wrist. Only joints move. */
import * as THREE from 'three';
import { POINTS, FACES } from './hand-mesh.js';
import { JOINTS, BONES, WEIGHTS as HOLD } from './hand-rig.js';

const V = (a) => new THREE.Vector3(...a), Q = () => new THREE.Quaternion(), rad = THREE.MathUtils.degToRad;
const PAD = V([0.55, -0.2, -0.8]); // where the open hand's thumb pad faces
const X = V([1, 0, 0]), Z = V([0, 0, 1]);
const bend = (deg) => Q().setFromAxisAngle(X, -rad(deg));
const frame = (x, y) => { const b = y.clone().normalize(), a = x.clone().addScaledVector(b, -x.dot(b)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b))); };
const padFrame = (pad, y) => frame(pad.clone().cross(y), y);
const HELD = [0.002, 0.034], WEBAMT = 1, WEBR = [0.016, 0.036];
const FINGERS = ['index', 'middle', 'ring', 'pinky'];

export function createHand() {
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
    return soften(web(mush(out)), SMOOTH, 1, 120, true);
  }
  // creases the bones leave are smoothed away, then the open hand's own relief is put back
  const frameAt = (P, i, m) => { const k1 = near[start[i]] * 3, o = i * 3; a1.set(P[k1] - P[o], P[k1 + 1] - P[o + 1], P[k1 + 2] - P[o + 2]); nrm.fromArray(N0, o); a1.addScaledVector(nrm, -a1.dot(nrm)).normalize(); a2.crossVectors(nrm, a1); return m.makeBasis(a1, a2, nrm); };
  const a1 = V([0, 0, 0]), a2 = V([0, 0, 0]), nrm = V([0, 0, 0]), m1 = new THREE.Matrix4(), d0 = V([0, 0, 0]); let N0;
  const normalsOf = (P) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(FACES), 1)); g.computeVertexNormals(); return g.attributes.normal.array; };
  const MUSH = 40;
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
  const BALL = (() => { const m = V([0, 0.022, -0.02]), p = V([0, 0, 0]); return Float32Array.from({ length: count }, (_, i) => { p.fromArray(base, i * 3); return (1 - THREE.MathUtils.smoothstep(p.distanceTo(m), 0.016, 0.036)) * THREE.MathUtils.smoothstep(-p.z, 0, 0.008); }); })();
  function web(P) {
    const a = V([0, 1, 0]).applyQuaternion(rest['thumb-meta']), amt = THREE.MathUtils.clamp(a.angleTo(a.clone().applyQuaternion(G['thumb-meta'].q)) / 0.6, 0, 1) * WEBAMT;
    if (amt < 0.02) return P;
    let A = Float32Array.from(P); const B = new Float32Array(P.length);
    for (let it = 0; it < 700; it++) { B.set(A); for (let i = 0; i < count; i++) { const w = WEB[i] * amt; if (w < 0.004) continue; let x = 0, y = 0, z = 0; const s = start[i], e = start[i + 1], o = i * 3; for (let k = s; k < e; k++) { const j = near[k] * 3; x += A[j]; y += A[j + 1]; z += A[j + 2]; } const d = e - s, f = (it % 2 ? -0.625 : 0.6) * w; B[o] += (x / d - A[o]) * f; B[o + 1] += (y / d - A[o + 1]) * f; B[o + 2] += (z / d - A[o + 2]) * f; } A.set(B); }
    P.set(A); return soften(P, BALL, amt, 110);
  }
  // shading directions for a set of positions, averaged a little so faint ripples in the skin don't show
  function normals(P) { const N = relax(normalsOf(P), 10); for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N; }
  return { normals, count, faces: FACES, joints: J, at, pose: (p) => { solve(p); return skin(); } };
}
