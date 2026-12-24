#!/usr/bin/env node
/* Turns the sculpted hand (a .glb made from the 🖐 reference by Stable Fast 3D) into hand-mesh.js:
   points welded, surface noise smoothed away without shrinking, moved into hand space (see cartoon.js:
   metres, wrist at the origin, fingers up +Y, back of the hand +Z, thumb on the −X side).
   node design/hand3d/bake-hand.mjs design/out/ref/mesh/sf3d-7.glb */
import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
const read = (i) => {
  const a = j.accessors[i], v = j.bufferViews[a.bufferView], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  const o = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), c = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
  return new T(bin.buffer.slice(o, o + c * T.BYTES_PER_ELEMENT));
};
const pr = j.meshes[0].primitives[0], P = read(pr.attributes.POSITION), I = read(pr.indices);
const map = new Map(), id = []; let V = [];
for (let i = 0; i < P.length / 3; i++) {
  const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], k = p.map((x) => Math.round(x * 1e5)).join();
  if (!map.has(k)) { map.set(k, V.length); V.push(p); }
  id.push(map.get(k));
}
const F = [];
for (let i = 0; i < I.length; i += 3) { const f = [id[I[i]], id[I[i + 1]], id[I[i + 2]]]; if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) F.push(f); }
const near = V.map(() => new Set());
for (const [a, c, d] of F) { near[a].add(c).add(d); near[c].add(a).add(d); near[d].add(a).add(c); }
const N = near.map((s) => [...s]);
// Taubin smoothing: a step in, a step out, so bumps go but the size stays
const step = (l) => { V = V.map((p, i) => { const q = N[i], m = [0, 0, 0]; for (const k of q) for (let c = 0; c < 3; c++) m[c] += V[k][c] / q.length; return p.map((x, c) => x + l * (m[c] - x)); }); };
for (let i = 0; i < 160; i++) { step(0.6); step(-0.612); }
// into hand space
export const K = 0.175;
V = V.map(([x, y, z]) => [(x - 0.072) * K, (y + 0.47) * K - 0.012, (z + 0.01) * K]);
const Q = 1e5, v16 = new Int16Array(V.flat().map((x) => Math.round(x * Q))), f16 = new Uint16Array(F.flat());
const b64 = (a) => Buffer.from(a.buffer).toString('base64');
fs.writeFileSync(new URL('./hand-mesh.js', import.meta.url), `/* The sculpted hand (made by bake-hand.mjs; don't edit): ${V.length} points in 1/${Q} m, ${F.length} triangles. */
const read = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
export const POINTS = Float32Array.from(read('${b64(v16)}', Int16Array), (x) => x / ${Q});
export const FACES = read('${b64(f16)}', Uint16Array);
`);
console.log(V.length, F.length, [0, 1, 2].map((c) => [Math.min(...V.map((p) => p[c])).toFixed(4), Math.max(...V.map((p) => p[c])).toFixed(4)].join('…')).join('  '));
