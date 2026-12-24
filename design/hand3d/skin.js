/* Bends the sculpted hand (hand-mesh.js) with the joints.

   Each finger's surface is remembered as "so far along the finger's centre line, and so far off it".
   In a pose the centre line runs through the joints, rounding each bend in a short curve, and the
   surface is put back round it: a bent finger curves and keeps its thickness, as in the emoji.
   Near the knuckles (and over the whole base of the thumb) this fades into the palm, which is rigid. */
import * as THREE from 'three';
import { POINTS, FACES } from './hand-mesh.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const V3 = THREE.Vector3;

/* A centre line as samples { p, t (forward), x (thumb side), k (0 at the first joint, 1 at the second…) }.
   chain: { pts: joints, x: each joint's sideways axis }. Always the same number of samples, so two poses
   of a chain correspond sample by sample. */
const BENDS = 10;
function line({ pts, x }, bend) {
  const last = pts.length - 1, out = [];
  const add = (p, k, ax) => out.push({ p, k, x: ax });
  add(pts[0].clone(), 0, x[0].clone());
  for (let j = 1; j < last; j++) {
    const P = pts[j], A = pts[j - 1], B = pts[j + 1], la = P.distanceTo(A), lb = P.distanceTo(B);
    const ca = Math.min(bend, la * 0.48) / la, cb = Math.min(bend, lb * 0.48) / lb;
    const from = P.clone().lerp(A, ca), to = P.clone().lerp(B, cb);
    // the curve cuts the corner; pushed back out part of the way, so the knuckle keeps its shape
    const ctrl = P.clone().add(P.clone().sub(from.clone().add(to).multiplyScalar(0.5)).multiplyScalar(0.45));
    for (let i = 0; i <= BENDS; i++) {
      const u = i / BENDS, w = 1 - u;
      add(from.clone().multiplyScalar(w * w).add(ctrl.clone().multiplyScalar(2 * w * u)).add(to.clone().multiplyScalar(u * u)),
        j - ca * w + cb * u, x[j - 1].clone().lerp(x[j], smooth(u)));
    }
  }
  add(pts[last].clone(), last, x[last].clone());
  out.forEach((s, i) => {
    s.t = out[Math.min(i + 1, out.length - 1)].p.clone().sub(out[Math.max(i - 1, 0)].p).normalize();
    s.x.addScaledVector(s.t, -s.x.dot(s.t)).normalize();
    s.z = new V3().crossVectors(s.x, s.t);
  });
  return out;
}

// Splits every triangle into four and rounds the result (Loop subdivision), for smooth outlines.
function subdivide(P, F) {
  const n = P.length / 3, mid = new Map(), opp = new Map(), key = (a, b) => (a < b ? a * n + b : b * n + a);
  const near = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = F[i + k], b = F[i + (k + 1) % 3], c = F[i + (k + 2) % 3], e = key(a, b);
    if (!opp.has(e)) opp.set(e, [a, b]);
    opp.get(e).push(c); near[a].add(b); near[b].add(a);
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = near[i].size, b = m === 3 ? 3 / 16 : 3 / (8 * m), s = [0, 0, 0];
    for (const q of near[i]) for (let c = 0; c < 3; c++) s[c] += P[q * 3 + c];
    for (let c = 0; c < 3; c++) out.push(P[i * 3 + c] * (1 - m * b) + s[c] * b);
  }
  for (const [e, [a, b, c, d = c]] of opp) { mid.set(e, out.length / 3); for (let q = 0; q < 3; q++) out.push((P[a * 3 + q] + P[b * 3 + q]) * 0.375 + (P[c * 3 + q] + P[d * 3 + q]) * 0.125); }
  const f = [];
  for (let i = 0; i < F.length; i += 3) {
    const [a, b, c] = [F[i], F[i + 1], F[i + 2]], x = mid.get(key(a, b)), y = mid.get(key(b, c)), z = mid.get(key(c, a));
    f.push(a, x, z, x, b, y, z, y, c, x, y, z);
  }
  return { P: Float32Array.from(out), F: Uint32Array.from(f) };
}

const SHAPE = subdivide(POINTS, FACES);
const COUNT = SHAPE.P.length / 3;

/* bind: the chains (4 fingers, then the thumb) as they run inside the sculpted hand.
   radius: each chain's radius at its joints. palm: how the palm's points move into the finished proportions. */
export function createSkin({ bind, radius, bend, palm }) {
  const lines = bind.map((c, i) => line(c, bend[i]));
  const { P, F } = SHAPE;
  const near = Array.from({ length: COUNT }, () => new Set());
  for (let i = 0; i < F.length; i += 3) for (let k = 0; k < 3; k++) near[F[i + k]].add(F[i + (k + 1) % 3]);
  const next = near.map((n) => [...n]);

  // where each point sits along and off each centre line
  const p = new V3(), q = new V3();
  const hits = Array.from({ length: COUNT }, (_, v) => {
    p.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    return lines.map((L, i) => {
      let best = null;
      for (let a = 0; a < L.length - 1; a++) {
        const A = L[a].p, B = L[a + 1].p, ab = q.copy(B).sub(A), l2 = ab.lengthSq();
        const f = clamp01(((p.x - A.x) * ab.x + (p.y - A.y) * ab.y + (p.z - A.z) * ab.z) / l2);
        const d = Math.hypot(p.x - A.x - f * ab.x, p.y - A.y - f * ab.y, p.z - A.z - f * ab.z);
        if (!best || d < best.d) best = { d, a, f };
      }
      const A = L[best.a], B = L[best.a + 1], f = best.f;
      best.k = A.k + (B.k - A.k) * f;
      const c = A.p.clone().lerp(B.p, f), t = A.t.clone().lerp(B.t, f).normalize(), x = A.x.clone().lerp(B.x, f); x.addScaledVector(t, -x.dot(t)).normalize();
      const o = p.clone().sub(c);
      best.o = [o.dot(x), o.dot(t), o.dot(new V3().crossVectors(x, t))];
      // the free part of a finger is made perfectly round, with a round tip, as in the emoji
      const [k0, k1, most] = i < 4 ? [1.05, 1.7, 1] : [2.0, 2.9, 0.75];
      const r = radius[i], j = Math.min(r.length - 1, Math.max(0, best.k - (i < 4 ? 1 : 0))), j0 = Math.floor(j), want = r[j0] + ((r[j0 + 1] ?? r[j0]) - r[j0]) * (j - j0);
      const to = 1 + (want / (best.d || 1) - 1) * smooth((best.k - k0) / (k1 - k0)) * most;
      if (best.d < want * 1.6) best.o = best.o.map((x) => x * to);
      return best;
    });
  });

  // how much each part has hold of each point, spread softly over the surface
  let W = hits.map((hit) => {
    const w = hit.map((h, i) => {
      const r = radius[i][0];
      if (i === 4) return smooth((h.k - 0.15) / 0.95) * (1 - smooth((h.d / radius[4][1] - 1.2) / 0.8));
      return smooth((h.k - 0.72) / 0.5) * (1 - smooth((h.d / r - 1.35) / 0.9));
    });
    const by = hit.slice(0, 4).map((h, i) => Math.exp(-((h.d / radius[i][0]) ** 2) * 1.6)), sum = by.reduce((a, b) => a + b, 1e-9);
    for (let i = 0; i < 4; i++) w[i] *= (by[i] / sum) * (1 - w[4]);
    return w;
  });
  const spread = (i, times) => {
    let a = Float32Array.from(W, (w) => w[i]);
    for (let n = 0; n < times; n++) { const b = new Float32Array(COUNT); for (let v = 0; v < COUNT; v++) { let m = 0; for (const u of next[v]) m += a[u]; b[v] = 0.35 * a[v] + 0.65 * m / next[v].length; } a = b; }
    // the free ends stay fully with their part
    W.forEach((w, v) => { const own = w[i] > 0.999 && hits[v][i].k > (i < 4 ? 1.7 : 2); w[i] = own ? 1 : a[v]; });
  };
  for (let i = 0; i < 4; i++) spread(i, 60);
  spread(4, 260);
  W.forEach((w, v) => { w[4] *= smooth((P[v * 3 + 1] - 0.002) / 0.022); }); // the wrist stays put in the sleeve

  // the sculpture's width and depth at each height (smoothed), for shaping the palm; below its rounded
  // end it counts as wide as just above
  const STEP = 0.0015, rows = new Map();
  for (let v = 0; v < COUNT; v++) {
    const y = Math.max(-0.004, P[v * 3 + 1]), r = Math.round(y / STEP); // (the thumb and fingers don't matter: only used low down)
    for (const n of [r - 1, r, r + 1]) {
      const e = rows.get(n) || rows.set(n, { x0: 1, x1: -1, z0: 1, z1: -1 }).get(n);
      e.x0 = Math.min(e.x0, P[v * 3]); e.x1 = Math.max(e.x1, P[v * 3]); e.z0 = Math.min(e.z0, P[v * 3 + 2]); e.z1 = Math.max(e.z1, P[v * 3 + 2]);
    }
  }
  const reach = (y) => {
    const f = Math.max(-0.004, y) / STEP, n = Math.floor(f), a = rows.get(n), b = rows.get(n + 1) || a;
    return Object.fromEntries(['x0', 'x1', 'z0', 'z1'].map((c) => [c, a[c] + (b[c] - a[c]) * (f - n)]));
  };

  const rest = new Float32Array(COUNT * 3); // the palm's place for every point
  const parts = bind.map(() => ({ i: [], w: [], a: [], f: [], o: [] })); // per chain: point, weight, sample, how far to the next, offset
  for (let v = 0; v < COUNT; v++) {
    const w = W[v]; let all = w.reduce((a, b) => a + b, 0);
    if (all > 1) { for (let i = 0; i < 5; i++) w[i] /= all; all = 1; }
    p.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    palm(p, reach(p.y)); rest.set([p.x * (1 - all), p.y * (1 - all), p.z * (1 - all)], v * 3);
    w.forEach((x, i) => { if (x > 1e-4) { const s = parts[i], h = hits[v][i]; s.i.push(v); s.w.push(x); s.a.push(h.a); s.f.push(h.f); s.o.push(...h.o); } });
  }

  // points where parts meet get evened out after bending: how much, and with which neighbours
  const top = new Float32Array(COUNT), total = new Float32Array(COUNT);
  for (const s of parts) s.i.forEach((v, n) => { top[v] = Math.max(top[v], s.w[n]); total[v] += s.w[n]; });
  const joins = [];
  for (let v = 0; v < COUNT; v++) { 
    const m = Math.max(top[v], 1 - total[v]);
    // …and so does the skin over the finger joints, where a bend can pinch a faint line
    let bendy = 0;
    W[v].forEach((w, i) => { const k = hits[v][i].k, [k0, k1] = i < 4 ? [1.3, 3.5] : [0.4, 2.45]; bendy = Math.max(bendy, w * smooth((k - k0) / 0.3) * smooth((k1 - k) / 0.3)); });
    const s = Math.max(m < 0.985 ? smooth((1 - m) * 4) * 0.6 : 0, bendy * 0.4);
    if (s > 0.01) joins.push({ v, s, n: next[v] });
  }

  /* Points for a pose. chains: the same chains, through the joints as they are now. */
  function pose(chains, out) {
    out.set(rest);
    chains.forEach((c, i) => {
      const L = line(c, bend[i]), s = parts[i];
      for (let n = 0; n < s.i.length; n++) {
        const A = L[s.a[n]], B = L[s.a[n] + 1], f = s.f[n], g = 1 - f, w = s.w[n], v = s.i[n] * 3, ox = s.o[n * 3], ot = s.o[n * 3 + 1], oz = s.o[n * 3 + 2];
        out[v] += w * (A.p.x * g + B.p.x * f + ox * (A.x.x * g + B.x.x * f) + ot * (A.t.x * g + B.t.x * f) + oz * (A.z.x * g + B.z.x * f));
        out[v + 1] += w * (A.p.y * g + B.p.y * f + ox * (A.x.y * g + B.x.y * f) + ot * (A.t.y * g + B.t.y * f) + oz * (A.z.y * g + B.z.y * f));
        out[v + 2] += w * (A.p.z * g + B.p.z * f + ox * (A.x.z * g + B.x.z * f) + ot * (A.t.z * g + B.t.z * f) + oz * (A.z.z * g + B.z.z * f));
      }
    });
    for (let it = 0; it < 30; it++) for (const { v, s, n } of joins) for (let c = 0; c < 3; c++) { let m = 0; for (const q of n) m += out[q * 3 + c]; out[v * 3 + c] += s * (m / n.length - out[v * 3 + c]); }
    return out;
  }
  return { count: COUNT, faces: SHAPE.F, pose };
}
