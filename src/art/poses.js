/*
 * Key poses for the Purchase Hands animation, as rig parameters.
 * Shared by the storyboard and the extension (globalThis.PurchaseHandsPoses).
 */
(function (root) {
  'use strict';

  const POSES = {
    // Taking hand: palm up, comes from the left.
    taker: {
      relaxed: { face: 'palm', curl: [0.45, 0.5, 0.55, 0.6], spread: 0.1, thumb: { angle: -20, bend: 15, reach: 0.8 } },
      open: { face: 'palm', curl: [0.05, 0.02, 0.05, 0.1], spread: 0.75, thumb: { angle: -62, bend: 12, reach: 1 } },
      grasp: {
        face: 'palm',
        curl: [0.92, 0.95, 0.95, 0.92],
        spread: 0.15,
        thumb: { angle: -8, bend: 30, reach: 1 },
        front: ['index', 'middle', 'ring', 'pinky'],
        thumbFront: true,
      },
    },
    // Giving top hand: back of the hand towards us, comes from the right.
    giver: {
      ready: { face: 'back', curl: [0.15, 0.5, 0.6, 0.66], spread: 0.4, thumb: { angle: -38, bend: 12, reach: 1 }, thumbSide: 1 },
      pinch: { face: 'back', curl: [0.62, 0.74, 0.8, 0.84], spread: 0.15, thumb: { angle: -6, bend: 16, reach: 1 }, thumbSide: 1 },
      release: { face: 'back', curl: [0, 0.18, 0.24, 0.3], spread: 0.85, thumb: { angle: -58, bend: 6, reach: 1 }, thumbSide: 1 },
    },
    // Wallet hand: palm up under the wallet, fingers curled over its far edge.
    wallet: {
      hold: {
        face: 'palm',
        curl: [0.7, 0.72, 0.72, 0.7],
        spread: 0.2,
        thumb: { angle: -10, bend: 20, reach: 1 },
        front: ['index', 'middle', 'ring', 'pinky'],
        thumbSide: 1,
      },
    },
  };

  root.PurchaseHandsPoses = POSES;
  if (typeof module === 'object' && module && module.exports) module.exports = POSES;
})(typeof globalThis !== 'undefined' ? globalThis : this);
