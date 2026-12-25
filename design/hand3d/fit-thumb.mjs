#!/usr/bin/env node
/* Finds the sizes of the thumb's bones, muscles and web (FLESH in thumb.js) that give back the sculpture's open hand.
   node design/hand3d/fit-thumb.mjs [rounds] → prints FLESH */
import { createHand } from './hand.js';
import { createThumb, FLESH, melt, share } from './thumb.js';

// the sculpture's thumb and the palm around it: both where the skin is and which way it faces, since that is what shading shows
const sc = createHand({ sculpted: true }), P = sc.pose({}).slice(), N = sc.normals(P), b = createHand(), bare = b.bare({}), J = b.joints, pts = [], v = J['thumb-meta'].clone(), HALF = 0.0005;
for (let i = 0; i < P.length; i += 3) {
  const was = b.wasThumb[i / 3], p = v.clone().fromArray(P, i); if ((i / 3) % (was ? 4 : 5) || !was && (p.y < -0.03 || p.y > 0.075 || p.x > 0.02)) continue;
  const d = bare.distance(p, 0.03); if (!was && bare.hit.extra > 0.1) continue; pts.push([p, d, v.clone().fromArray(N, i), bare.hit.normal.clone()]);
}
const cost = (F) => {
  const f = createThumb(J, F).flesh({}), g = v.clone(); let s = 0;
  for (const [p, d, n, m] of pts) {
    const a = f.at(p), k = f.soft(p), e = melt(d, a, k) * 1000, w = share(d, a, k); s += Math.min(e * e, 25); if (!w) continue;
    for (const c of ['x', 'y', 'z']) { p[c] += HALF; g[c] = (f.at(p) - a) / HALF; p[c] -= HALF; }
    s += 60 * g.multiplyScalar(w).addScaledVector(m, 1 - w).normalize().distanceToSquared(n);
  }
  return s / pts.length;
};
let F = { ...FLESH, knuckle: 10.6, joint: 10.9, tip: 11, dorsal: 7, web: 7, end: 12, heel: 10, heelX: 8, heelY: 6, heelZ: -4, ball: 12, ballIn: 8, ballX: -10, ballY: 22, ballZ: 7 }, best = cost(F); const step = Object.fromEntries(Object.keys(F).map((k) => [k, k === 'webAt' ? 0.1 : 2]));
console.error('points', pts.length, 'start', Math.sqrt(best).toFixed(2), '(mm, and direction)');
for (let r = 0; r < +(process.argv[2] || 6); r++) {
  for (const k in F) { let hit = false; for (const d of [step[k], -step[k]]) { const G = { ...F, [k]: +(F[k] + d).toFixed(3) }; if (!/[XYZxz]$/.test(k) && G[k] < (k === 'webAt' ? 0.4 : 4) || k === 'webAt' && G[k] > 1 || k === 'melt' && G[k] > 20 || k === 'inner' && (G[k] > 24 || G[k] < 12) || G.knuckle < 10.4 || G.tip > G.joint + 0.3 || G.dorsal < 6 || G.web < 6 || G.end < 11 || Math.abs(G.heelX) > 12 || Math.abs(G.heelY) > 10 || G.heel < 8 || G.ballIn > 9 || G.ball > 13 || /^edge/.test(k)) continue; const c = cost(G); if (c < best) { best = c; F = G; hit = true; break; } } if (!hit) step[k] /= 2; }
  console.error('round', r + 1, Math.sqrt(best).toFixed(3), '(mm, and direction)');
}
console.log(JSON.stringify(F));
