/* The logo's shape, and the popup's first background: a Reuleaux triangle (constant width, each side
   an arc centred on the opposite corner) with softly rounded corners, in units of the popup's square.
   One corner points down into the page, turned 14° towards the right (dir: the direction it
   points, in degrees clockwise from the right); the side across the top runs just past the top
   edge and the right corner just past the right edge, so it sits flush in the page's corner.
   Shape, size and angle as set by hand on the storyboard ("Glass triangle · shape and angle"). */
const TRIANGLE = { cx: 0.614, cy: 0.346, width: 0.983, round: 0.049, dir: 76 }; // 15% up from the storyboard's size

/** Outline points of the rounded triangle: for each outward normal direction, the boundary point
    that faces it (a corner's rounding, or a point on the arc opposite a corner). */
function trianglePoints(n = 180, shape = TRIANGLE) {
  const { cx, cy, width: w, round: r, dir } = shape;
  const R = w / Math.sqrt(3);
  const rad = (d) => (d * Math.PI) / 180;
  const off = (a, b) => ((a - b + 540) % 360) - 180; // signed angle a − b in (−180, 180]
  const V = [0, 1, 2].map((k) => [cx + R * Math.cos(rad(dir + 120 * k)), cy + R * Math.sin(rad(dir + 120 * k))]);
  const pts = [];
  for (let j = 0; j < n; j++) {
    const phi = dir + (360 * j) / n;
    const nx = Math.cos(rad(phi)), ny = Math.sin(rad(phi));
    let p = null;
    for (let k = 0; k < 3 && !p; k++) {
      if (Math.abs(off(phi, dir + 120 * k)) <= 30) p = V[k];
      else if (Math.abs(off(phi, dir + 120 * k + 180)) <= 30) p = [V[k][0] + w * nx, V[k][1] + w * ny];
    }
    pts.push([p[0] + r * nx, p[1] + r * ny]);
  }
  return pts;
}
