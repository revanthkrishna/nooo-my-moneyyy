#!/usr/bin/env node
/* Ties the sculpted hand (hand-mesh.js) to a real hand's joints → hand-rig.js.

   How skin follows bone is copied from a rigged hand made by an artist (the Godot XR Tools hand,
   public domain, by Miodrag Sejic): that hand is stretched bone by bone until its joints sit where
   the sculpture's do, then every point of the sculpture takes on the weights of the nearest skin.
   node design/hand3d/bake-rig.mjs <the rigged hand as { v, f, w, j } JSON> */
import fs from 'node:fs';
import * as THREE from 'three';
import { POINTS, FACES } from './hand-mesh.js';

const V = (...a) => new THREE.Vector3(...a);
/* The sculpture's joints (its own units → metres in hand space). Lengths follow a real hand's: the
   knuckle sits a fifth of the visible finger below the web; the finger's bones are 48 / 28 / 24 % of
   what's beyond it; the thumb's knuckle is where the references fold it, at the hand's edge. */
const M = (x, y, z) => V((x - 0.072) * 0.175, (y + 0.47) * 0.175 - 0.012, (z + 0.01) * 0.175);
const finger = (a, b) => { const A = M(...a), B = M(...b); return [0, 0.49, 0.79, 1].map((k) => A.clone().lerp(B, k)); };
const J = {};
const put = (f, pts) => ['prox', 'mid', 'dist', 'tip'].forEach((s, i) => { J[`${f}-${s}`] = pts[i]; });
put('index', finger([-0.080, 0.000, -0.020], [-0.0948, 0.365, 0.0005]));
put('middle', finger([0.066, 0.012, -0.014], [0.076, 0.425, 0.0115]));
put('ring', finger([0.208, -0.004, -0.004], [0.240, 0.378, 0.024]));
put('pinky', finger([0.338, -0.075, 0.006], [0.396, 0.200, 0.0275]));
[['meta', [-0.045, -0.375, -0.058]], ['prox', [-0.203, -0.160, -0.059]], ['dist', [-0.294, -0.060, -0.057]], ['tip', [-0.368, 0.000, -0.053]]].forEach(([s, p]) => { J[`thumb-${s}`] = M(...p); });
J.wrist = M(0.072, -0.47, -0.045);
for (const [f, x] of [['index', 0.02], ['middle', 0.07], ['ring', 0.12], ['pinky', 0.17]]) J[`${f}-meta`] = M(x, -0.36, -0.045);

const src = JSON.parse(fs.readFileSync(process.argv[2]));
const SJ = Object.fromEntries(Object.entries(src.j).map(([k, p]) => [k, V(...p)]));
const FING = ['index', 'middle', 'ring', 'pinky'];
const next = { meta: 'prox', prox: 'mid', mid: 'dist', dist: 'tip' };
const child = (n) => { const [f, s] = n.split('-'); return f === 'thumb' && s === 'prox' ? 'thumb-dist' : `${f}-${next[s]}`; };
// how much rounder the sculpture is than the real hand, per part
const GIRTH = { index: 1.35, middle: 1.4, ring: 1.4, pinky: 1.45, thumb: 1.35 };
const frame = (x, y) => { const Y = y.clone().normalize(), X = x.clone().addScaledVector(Y, -x.dot(Y)).normalize(); return new THREE.Matrix4().makeBasis(X, Y, V().crossVectors(X, Y)); };
const move = {};
for (const n of Object.keys(SJ)) {
  const [f, s] = n.split('-');
  if (!s || s === 'tip') continue;
  const c = child(n), a = SJ[n], b = SJ[c], A = J[n], B = J[c], side = f === 'thumb' ? V(0, 0, 1) : V(1, 0, 0);
  const g = s === 'meta' && f !== 'thumb' ? 1.2 : GIRTH[f];
  move[n] = new THREE.Matrix4().makeTranslation(...A.toArray()).multiply(frame(side, B.clone().sub(A))).multiply(new THREE.Matrix4().makeScale(g, B.distanceTo(A) / b.distanceTo(a), g))
    .multiply(frame(side, b.clone().sub(a)).invert()).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z));
  if (s === 'dist') move[`${f}-tip`] = move[n];
}
move.wrist = move.palm = move['middle-meta'];
const warped = src.w.map((w, i) => { const p = V(...src.v.slice(i * 3, i * 3 + 3)), o = V(); let t = 0; for (const [n, x] of w) { o.addScaledVector(p.clone().applyMatrix4(move[n]), x); t += x; } return o.divideScalar(t); });

const normals = (P, F) => { const N = P.map(() => V()); for (let i = 0; i < F.length; i += 3) { const [a, b, c] = [P[F[i]], P[F[i + 1]], P[F[i + 2]]]; const n = b.clone().sub(a).cross(c.clone().sub(a)); for (let k = 0; k < 3; k++) N[F[i + k]].add(n); } return N.map((n) => n.normalize()); };
const P = []; for (let i = 0; i < POINTS.length; i += 3) P.push(V(POINTS[i], POINTS[i + 1], POINTS[i + 2]));
const NP = normals(P, FACES), NW = normals(warped, src.f);
// the bones that move: the palm is one piece (the four metacarpals hardly move)
const BONES = ['palm', ...FING.flatMap((f) => ['prox', 'mid', 'dist'].map((s) => `${f}-${s}`)), 'thumb-meta', 'thumb-prox', 'thumb-dist'];
const bone = (n) => { const [f, s] = n.split('-'); if (!s || (s === 'meta' && f !== 'thumb')) return 0; return BONES.indexOf(`${f}-${s === 'tip' ? 'dist' : s}`); };
let W = P.map((p, i) => {
  const near = [];
  warped.forEach((q, k) => { const d = p.distanceTo(q) * (1 + 1.5 * (1 - Math.max(0, NP[i].dot(NW[k])))); near.push([d, k]); });
  near.sort((a, b) => a[0] - b[0]);
  const w = new Float64Array(BONES.length); let t = 0;
  for (const [d, k] of near.slice(0, 6)) { const g = 1 / (d + 0.001) ** 2; for (const [n, x] of src.w[k]) { w[bone(n)] += g * x; t += g * x; } }
  return w.map((x) => x / t);
});
// spread softly over the skin
const nb = P.map(() => new Set()); for (let i = 0; i < FACES.length; i += 3) for (let k = 0; k < 3; k++) { nb[FACES[i + k]].add(FACES[i + (k + 1) % 3]); nb[FACES[i + (k + 1) % 3]].add(FACES[i + k]); }
const N = nb.map((s) => [...s]);
const PASSES = (c) => (c === 0 || BONES[c] === 'thumb-meta' ? 180 : 25);
for (let c = 0; c < BONES.length; c++) {
  let a = W.map((w) => w[c]);
  for (let it = 0; it < PASSES(c); it++) a = a.map((x, i) => 0.4 * x + 0.6 * N[i].reduce((s, k) => s + a[k], 0) / N[i].length);
  W.forEach((w, i) => { w[c] = a[i]; });
}
W = W.map((w) => { const t = w.reduce((a, b) => a + b); return w.map((x) => x / t); });
const bytes = new Uint8Array(P.length * BONES.length);
W.forEach((w, i) => w.forEach((x, c) => { bytes[i * BONES.length + c] = Math.round(x * 255); }));
fs.writeFileSync(new URL('./hand-rig.js', import.meta.url), `/* The sculpted hand's joints and how its skin follows them (made by bake-rig.mjs; don't edit).
   WEIGHTS: for every point of hand-mesh.js, how much each of BONES holds it (0…255). */
export const JOINTS = ${JSON.stringify(Object.fromEntries(Object.entries(J).map(([k, p]) => [k, p.toArray().map((x) => +x.toFixed(5))])))};
export const BONES = ${JSON.stringify(BONES)};
export const WEIGHTS = Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'), (c) => c.charCodeAt(0));
`);
const far = P.map((p) => Math.min(...warped.map((q) => q.distanceTo(p)))).sort((a, b) => a - b);
console.log('distance from the sculpture to the stretched hand, mm: median', (far[far.length >> 1] * 1000).toFixed(1), 'worst', (far[far.length - 1] * 1000).toFixed(1));
