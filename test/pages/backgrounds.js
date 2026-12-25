/* Other backgrounds to try in the popup, on animation-preview.html only (the extension has its own
   rectangle, in src/animation.js). Each: points (the outline, in overlay units, 0..1 across the
   popup's square), shift (moves the hands to the middle of it) and bg (how it comes and goes). */
(() => {
  const HANDS_X = 0.7; // the middle of the hands in the frames

  /* The triangle the popup had first (the logo still has it), past the page's top and right edges. */
  const triangle = {
    points: trianglePoints(),
    shift: [0.61 - HANDS_X, 0],
    bg: { motion: 'slide', in: [0, 0.22], out: [1.42, 1.58] },
  };

  /* A squircle, floating near the page's corner: |x|^n + |y|^n = 1, n = 5 being the shape of
     Apple's app icons. */
  const GAP = 0.04, HALF = 0.4375, N = 5;
  const cx = 1 - GAP - HALF, cy = GAP + HALF;
  const soft = (v) => Math.sign(v) * Math.abs(v) ** (2 / N);
  const squircle = {
    points: Array.from({ length: 192 }, (_, i) => {
      const a = (i / 96) * Math.PI;
      return [cx + HALF * soft(Math.cos(a)), cy + HALF * soft(Math.sin(a))];
    }),
    shift: [cx - HANDS_X, GAP],
    bg: { motion: 'fade', in: [0, 0.3], out: [1.38, 1.6] },
  };

  window.BACKGROUNDS = { triangle, squircle };
})();
