/* The thumb, built the way a real one works and grown out of the palm.

   Joints. The base joint is a saddle with two fixed, skewed axes (Hollister 1992): flexion turns about an axis in
   the wrist bone, abduction about one ≈9 mm further up, in the thumb's own hand-bone, 124° apart. As it bends the
   bone rolls by itself (≈0.44° per degree, 17° at most: D'Agostino 2017, Cooney 1981). The two joints beyond only hinge.
   Muscles. Three run from the wrist to the thumb's knuckle and make the pad; they keep their volume, so they bunch up
   as the thumb folds in. Another, along the hand's edge to the index knuckle, pops out as the
   thumb closes in, and a sheet of skin spans the web.
   Skin. All of it is one smooth surface: wide, soft joins at the base, a crisp crease where the thumb lies on a finger.

   thumb: { flex, abd, mcp, ip } in degrees from the open hand. Real thumbs reach about 53, 42, 60 and 88. */
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp, S = THREE.MathUtils.smoothstep, mix = THREE.MathUtils.lerp;
export const LIMITS = { flex: [-15, 60], abd: [-10, 48], mcp: [-25, 62], ip: [-20, 85] };

// smooth union: the surfaces melt together within k; w is how much of b shows
export const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
export const share = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return a < b ? h / 2 : 1 - h / 2; };

// a rod from a to b whose thickness runs from r0 to r1
function rod(p, a, b, r0, r1) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, px = p.x - a.x, py = p.y - a.y, pz = p.z - a.z;
  const l2 = bx * bx + by * by + bz * bz, rr = r0 - r1, a2 = l2 - rr * rr, il2 = 1 / l2, y = px * bx + py * by + pz * bz, z = y - l2;
  const cx = px * l2 - bx * y, cy = py * l2 - by * y, cz = pz * l2 - bz * y, x2 = cx * cx + cy * cy + cz * cz, y2 = y * y * l2, z2 = z * z * l2, k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r1;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r0;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r0;
}
// a sheet of flesh: distance to the triangle abc, less its half-thickness (which may differ at each corner)
const T0 = new THREE.Triangle(), tc = V(0, 0, 0), tb = V(0, 0, 0);
function sheet(p, a, b, c, ra, rb, rc) { T0.set(a, b, c); T0.closestPointToPoint(p, tc); T0.getBarycoord(tc, tb); return tc.distanceTo(p) - (ra * tb.x + rb * tb.y + rc * tb.z); }

// sizes in millimetres, fitted to the sculpture's open hand (fit-thumb.mjs)
export const FLESH = {
  heel: 8, pad: 12.2, knuckle: 10.4, joint: 11, tip: 11.3, end: 11, ball: 13, ballIn: 9, edge: 14, edgeX: 1, web: 6.4,
  dorsal: 6, heelX: 11.8, heelY: 10, heelZ: -4.3, padX: 2.7, padZ: 0.3, ballX: -18, ballY: 28.2, ballZ: 4.8, kx: 1.7, kz: -1.2, jx: -0, jz: -0.2, tx: -0.8, tz: -0.3, webAt: 0.56, inner: 12, melt: 14.5,
};

export function createThumb(J, F = FLESH) {
  const mm = (x) => x / 1000, C = J['thumb-meta'], K = J['thumb-prox'], I = J['thumb-dist'], E = J['thumb-tip'];
  const d0 = K.clone().sub(C).normalize(), L0 = K.distanceTo(C);
  // flexion sweeps the thumb across the palm and a little forward; abduction lifts it off the palm, 124° between the axes
  const across = V(d0.y, -d0.x, 0).multiplyScalar(Math.cos(rad(28))).add(V(0, 0, -Math.sin(rad(28)))).normalize();
  const flexAxis = d0.clone().cross(across).normalize(), n0 = flexAxis.clone().cross(d0).normalize();
  const abdAxis = flexAxis.clone().multiplyScalar(Math.cos(rad(124))).addScaledVector(n0, Math.sin(rad(124))).normalize();
  { const m = abdAxis.clone().cross(d0); if (m.z > 0) abdAxis.negate(); }
  const abdAt = C.clone().addScaledVector(d0, 0.009);
  // the thumb is turned about 80° from the fingers, so its pad looks across at them, not down at the palm
  const shaft = I.clone().sub(K).normalize(), pad = V(0.8, 0, -0.6).addScaledVector(shaft, -V(0.8, 0, -0.6).dot(shaft)).normalize(), hinge = shaft.clone().cross(pad).normalize();

  function solve(t = {}) {
    const g = (k) => clamp(t[k] || 0, ...LIMITS[k]), flex = g('flex'), abd = g('abd');
    const about = (q, o) => (p) => p.clone().sub(o).applyQuaternion(q).add(o), turn = (axis, deg) => Q().setFromAxisAngle(axis, rad(deg));
    const qa = turn(abdAxis, abd), qr = turn(d0, clamp(0.44 * flex + 0.12 * abd, -6, 17) * -1), qf = turn(flexAxis, flex), qm = qf.clone().multiply(qa).multiply(qr);
    const meta = (p) => about(qf, C)(about(qa, abdAt)(about(qr, C)(p)));
    const qk = turn(hinge, g('mcp')), prox = (p) => meta(about(qk, K)(p)), qi = turn(hinge, g('ip')), dist = (p) => prox(about(qi, I)(p));
    const spin = qm.clone().multiply(qk);
    return { meta, prox, dist, qm, qk: spin, qi: spin.clone().multiply(qi), K: meta(K), I: prox(I), E: dist(E), flex, abd };
  }

  function flesh(pose) { // → distance to the posed thumb
    const s = solve(pose), side = V(-d0.y, d0.x, 0).normalize(), back = side.clone().cross(d0).normalize();
    const off = (p, x, z) => p.clone().addScaledVector(side, mm(x)).addScaledVector(back, mm(z)), at = (u, x = 0, z = 0) => off(C.clone().lerp(K, u), x, z);
    // a muscle keeps its volume: pulled shorter, it swells
    const swell = (a, b, a1, b1) => clamp(Math.sqrt(a.distanceTo(b) / a1.distanceTo(b1)), 0.88, 1.2);
    const heel = at(0.05).add(V(mm(F.heelX), mm(F.heelY), mm(F.heelZ))), ballA = V(mm(F.ballX - 3), mm(F.ballY + 13), mm(F.ballZ - 13)), ballB = at(0.9, -3);
    const k = s.meta(off(K, F.kx, F.kz)), belly = s.meta(at(0.5, F.padX, F.padZ)).lerp(at(0.5, F.padX, F.padZ), 0.15), i = s.prox(off(I, F.jx, F.jz)), e = s.dist(off(E, F.tx, F.tz)), ball1 = s.meta(ballB), fat = swell(ballA, ballB, ballA, ball1);
    // held up, the thumb hollows out above the wrist, between its two tendons (the "snuffbox")
    { const up = S(-s.flex, 0, 14), out = s.meta(at(0.5, 1)).sub(s.meta(at(0.5))).normalize(); belly.addScaledVector(out, -mm(5) * up); k.addScaledVector(out, -mm(1.6) * up); }
    // one drumstick from the wrist to the tip: a smooth curve through the joints, thick at the pad and even beyond the knuckle
    const curve = new THREE.CatmullRomCurve3([heel, belly, k, i, e], false, 'centripetal'), R = [F.heel, F.pad * fat, F.knuckle, F.joint, F.tip].map(mm), path = [], N = 12, end = mm(F.end);
    for (let q = 0; q <= N * 4; q++) { const u = q / N, a = Math.min(3, Math.floor(u)), f = u - a, r = (z) => R[clamp(z, 0, 4)], m0 = (r(a + 1) - r(a - 1)) / 2, m1 = (r(a + 2) - r(a)) / 2; path.push([curve.getPoint(q / N / 4), (2 * f ** 3 - 3 * f * f + 1) * r(a) + (f ** 3 - 2 * f * f + f) * m0 + (3 * f * f - 2 * f ** 3) * r(a + 1) + (f ** 3 - f * f) * m1]); }
    { const ax = curve.getTangent(1); for (let q = N * 3; q <= N * 4; q++) { const t = path[q][0].clone().sub(e).dot(ax) + R[4]; if (t > R[4] - end) path[q][1] *= Math.sqrt(Math.max(0.05, 1 - ((t - R[4] + end) / (end * 1.35)) ** 2)); } }
    // the inner half of the pad, and the web: a sheet from the thumb to the index finger's knuckle
    const mid = ballA.clone().lerp(ball1, 0.5).add(V(0, 0, -mm(12) * (fat - 1))), inner = s.meta(at(F.webAt, -2)), top = s.meta(at(1.02, -1)), index = J['index-prox'].clone().add(V(mm(-3), mm(-13), mm(-4)));
    // the muscle on the hand's edge, from the thumb's bone to the index knuckle: flat when the hand is open, a round belly as the thumb closes in
    const shut = S(s.flex + s.abd * 0.5, 5, 48), edge = [], along = [[-20, 8, -8, 8, 10.8], [-24, 25, -8, 8, 14.8], [-26 - F.edgeX, 42, -7, 7, F.edge], [-27 - F.edgeX / 2, 59, -5, 5, F.edge - 1.4], [-28, 75, -3, 4, 9]];
    { const line = new THREE.CatmullRomCurve3(along.map(([x, y, z]) => V(mm(x), mm(y), mm(z)))), size = new THREE.CatmullRomCurve3(along.map((a, q) => V(q, mm(mix(a[3], a[4], shut)), 0))); for (let q = 0; q <= 12; q++) edge.push([line.getPoint(q / 12), size.getPoint(q / 12).y]); }
    const rm = mm(F.inner), [rb, ri, rw, rd] = [F.ball * fat, F.ballIn, F.web, F.dorsal].map(mm), ax = i.clone().sub(k).normalize();
    const f = J['index-prox'], distance = (p) => {
      let d = 1; for (let q = 0; q < N * 4; q++) { const a = path[q], b = path[q + 1], x = rod(p, a[0], b[0], a[1], b[1]); if (x < d) d = x; }
      d = melt(d, Math.min(rod(p, ballA, mid, ri, rb), rod(p, mid, ball1, rb, rw)), rm);
      let e = 1; for (let q = 0; q < 12; q++) { const a = edge[q], b = edge[q + 1], x = rod(p, a[0], b[0], a[1], b[1]); if (x < e) e = x; } d = melt(d, e, rm);
      d = melt(d, sheet(p, top, inner, index, rw, rw, rd), rm);
      return d + 0.016 * S(p.x, f.x + 0.003, f.x + 0.018) * S(p.y, f.y - 0.008, f.y + 0.01) * S(p.z, -0.034, -0.02); // and nothing of it reaches between the fingers
    };
    return { solved: s, at: distance, // how widely the thumb melts into the palm here: widest at the wrist and in mid-palm, only a crease beyond its knuckle
      soft: (p) => mix(mix(mix(mm(F.melt), 0.026, S(-p.y, -0.034, -0.008)), 0.018, S(p.x, -0.02, 0.004)), 0.0012, S((p.x - k.x) * ax.x + (p.y - k.y) * ax.y + (p.z - k.z) * ax.z, 0.004, 0.028)) };
  }
  return { solve, flesh };
}
