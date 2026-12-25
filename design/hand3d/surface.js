/* Joining two shapes into one skin.
   near(P, N, faces, extra) → { distance(p, max), hit } : signed distance to a mesh, with the smoothed normal there.
   skin(field, box, step) → the surface where field(p) = 0, as { positions, faces }. */
import * as THREE from 'three';

export function near(P, N, faces, extra) {
  // a tree of boxes over the triangles, so a search only opens the few that could hold the nearest
  const m = faces.length / 3, order = Uint32Array.from({ length: m }, (_, i) => i), mid = new Float32Array(m * 3), box = [], kids = [], LEAF = 4;
  for (let f = 0; f < m; f++) for (let c = 0; c < 3; c++) mid[f * 3 + c] = (P[faces[f * 3] * 3 + c] + P[faces[f * 3 + 1] * 3 + c] + P[faces[f * 3 + 2] * 3 + c]) / 3;
  const build = (a, b) => {
    const id = kids.length / 2, lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; kids.push(0, 0);
    for (let q = a; q < b; q++) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const v = P[faces[order[q] * 3 + k] * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
    box.push(...lo, ...hi);
    if (b - a <= LEAF) { kids[id * 2] = -a - 1; kids[id * 2 + 1] = b; return id; }
    const size = hi.map((v, c) => v - lo[c]), c = size.indexOf(Math.max(...size)), h = (a + b) >> 1; order.subarray(a, b).sort((x, y) => mid[x * 3 + c] - mid[y * 3 + c]);
    kids[id * 2] = build(a, h); kids[id * 2 + 1] = build(h, b); return id;
  };
  build(0, m); const B = Float32Array.from(box), K = Int32Array.from(kids), stack = new Int32Array(64), hit = { d: 0, normal: new THREE.Vector3(), extra: 0 };
  const gap = (n, x, y, z) => { const o = n * 6, dx = Math.max(B[o] - x, 0, x - B[o + 3]), dy = Math.max(B[o + 1] - y, 0, y - B[o + 4]), dz = Math.max(B[o + 2] - z, 0, z - B[o + 5]); return dx * dx + dy * dy + dz * dz; };
  function distance(p, max = 0.02) {
    const { x, y, z } = p; let best = max * max, face = -1, bv = 0, bw = 0, top = 0; stack[top++] = 0;
    while (top) {
      const n = stack[--top]; if (gap(n, x, y, z) >= best) continue; const l = K[n * 2], r = K[n * 2 + 1];
      if (l >= 0) { const near = gap(l, x, y, z) < gap(r, x, y, z); stack[top++] = near ? r : l; stack[top++] = near ? l : r; continue; }
      for (let q = -l - 1; q < r; q++) { // nearest point of the triangle, as a + v·ab + w·ac
        const f = order[q] * 3, i = faces[f] * 3, j = faces[f + 1] * 3, k = faces[f + 2] * 3, ax = P[i], ay = P[i + 1], az = P[i + 2];
        const ux = P[j] - ax, uy = P[j + 1] - ay, uz = P[j + 2] - az, tx = P[k] - ax, ty = P[k + 1] - ay, tz = P[k + 2] - az, px = x - ax, py = y - ay, pz = z - az;
        const d1 = ux * px + uy * py + uz * pz, d2 = tx * px + ty * py + tz * pz, uu = ux * ux + uy * uy + uz * uz, ut = ux * tx + uy * ty + uz * tz, tt = tx * tx + ty * ty + tz * tz;
        const d3 = d1 - uu, d4 = d2 - ut, d5 = d1 - ut, d6 = d2 - tt, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4; let v, w;
        if (d1 <= 0 && d2 <= 0) v = w = 0; else if (d3 >= 0 && d4 <= d3) { v = 1; w = 0; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); w = 0; } else if (d6 >= 0 && d5 <= d6) { v = 0; w = 1; }
        else if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6); } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + d5 - d6); v = 1 - w; } else { const s = 1 / (va + vb + vc); v = vb * s; w = vc * s; }
        const ex = px - v * ux - w * tx, ey = py - v * uy - w * ty, ez = pz - v * uz - w * tz, e = ex * ex + ey * ey + ez * ez; if (e < best) { best = e; face = f; bv = v; bw = w; }
      }
    }
    if (face < 0) { hit.d = max; hit.extra = 0; hit.normal.set(0, 0, 0); return max; }
    const i = faces[face], j = faces[face + 1], k = faces[face + 2], bu = 1 - bv - bw, c = (A, o) => A[i * 3 + o] * bu + A[j * 3 + o] * bv + A[k * 3 + o] * bw;
    hit.normal.set(c(N, 0), c(N, 1), c(N, 2)).normalize(); hit.extra = extra ? extra[i] * bu + extra[j] * bv + extra[k] * bw : 0;
    return hit.d = Math.sqrt(best) * ((x - c(P, 0)) * hit.normal.x + (y - c(P, 1)) * hit.normal.y + (z - c(P, 2)) * hit.normal.z < 0 ? -1 : 1);
  }
  return { distance, hit };
}

export function skin(field, lo, hi, step = 0.001) {
  const B = 4, n = [0, 1, 2].map((c) => Math.ceil((hi[c] - lo[c]) / step / B) * B + 1), id = (x, y, z) => x + n[0] * (y + n[1] * z);
  const val = new Float32Array(n[0] * n[1] * n[2]).fill(NaN), p = new THREE.Vector3();
  const get = (x, y, z) => { const i = id(x, y, z); if (val[i] !== val[i]) val[i] = field(p.set(lo[0] + x * step, lo[1] + y * step, lo[2] + z * step)); return val[i]; };
  const point = new Map(), pos = [], faces = [], blocks = [], reach = step * B * 1.1;
  for (let z = 0; z < n[2] - 1; z += B) for (let y = 0; y < n[1] - 1; y += B) for (let x = 0; x < n[0] - 1; x += B) if (Math.abs(field(p.set(lo[0] + (x + B / 2) * step, lo[1] + (y + B / 2) * step, lo[2] + (z + B / 2) * step))) < reach) blocks.push([x, y, z]);
  const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]], v = new Float32Array(8);
  for (const [bx, by, bz] of blocks) for (let z = bz; z < bz + B; z++) for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) {
    let inside = 0; for (let k = 0; k < 8; k++) if ((v[k] = get(x + (k & 1), y + (k >> 1 & 1), z + (k >> 2))) < 0) inside++; if (!inside || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, m = 0; for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) { const t = v[a] / (v[a] - v[b]); sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++; }
    point.set(id(x, y, z), pos.length / 3); pos.push(lo[0] + (x + sx / m) * step, lo[1] + (y + sy / m) * step, lo[2] + (z + sz / m) * step);
  }
  const quad = (a, b, c, d, flip) => { if (a === undefined || b === undefined || c === undefined || d === undefined) return; flip ? faces.push(a, c, b, a, d, c) : faces.push(a, b, c, a, c, d); };
  for (const i of point.keys()) {
    const x = i % n[0], y = Math.floor(i / n[0]) % n[1], z = Math.floor(i / n[0] / n[1]), s = get(x, y, z) < 0;
    if (y && z && s !== get(x + 1, y, z) < 0) quad(point.get(id(x, y - 1, z - 1)), point.get(id(x, y, z - 1)), point.get(i), point.get(id(x, y - 1, z)), !s);
    if (x && z && s !== get(x, y + 1, z) < 0) quad(point.get(id(x - 1, y, z - 1)), point.get(id(x - 1, y, z)), point.get(i), point.get(id(x, y, z - 1)), !s);
    if (x && y && s !== get(x, y, z + 1) < 0) quad(point.get(id(x - 1, y - 1, z)), point.get(id(x, y - 1, z)), point.get(i), point.get(id(x - 1, y, z)), !s);
  }
  return { positions: Float32Array.from(pos), faces: Uint32Array.from(faces) };
}
