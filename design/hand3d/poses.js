// The hand in the reference emojis' poses, for poses.html: joint angles only, the hand itself never changes.
// turn: pitch, yaw, roll in degrees; ref: the picture whose pose it takes.
const F = { mcp: 84, pip: 108, dip: 12, spread: 0 };
const ACROSS = { dir: [.17, .68, -.71], mcp: 53, pad: [1, .2, -.1], ip: 0 };
const flat = (a) => ({ index: { spread: a[0], mcp: 0 }, middle: { spread: a[1], mcp: 0 }, ring: { spread: a[2], mcp: 0 }, pinky: { spread: a[3], mcp: 0 } });
const clap = { ...flat([-1, 0, 1, 2]), thumb: { dir: [-.56, .8, .05], pad: [.6, 0, -.8], mcp: 14, ip: 6 } };
const pray = { ...flat([1, 0, -1, -2]), thumb: { dir: [-.2, .95, -.2], pad: [.6, 0, -.8], mcp: 12, ip: 0 } };
export const POSES = {
  open: { ref: 'ref-7.webp', turn: [0, 180, 0], p: {} },
  peace: { ref: 'ref-8.png', turn: [0, 180, 0], p: { index: { spread: -11 }, middle: { spread: 9 }, ring: { ...F, spread: -5 }, pinky: { ...F, spread: -9 }, thumb: ACROSS } },
  horns: { ref: 'ref-2.png', turn: [0, 180, 0], p: { index: { spread: -3 }, middle: F, ring: F, pinky: { spread: 3 }, thumb: ACROSS } },
  crossed: { ref: 'ref-11.png', turn: [0, 170, 0], p: { index: { spread: 22, mcp: 13, pip: 4 }, middle: { spread: -9, mcp: -8 }, ring: { ...F, spread: -12 }, pinky: { ...F, spread: -14 }, thumb: ACROSS } },
  up: { ref: 'ref-9.png', turn: [0, 184, -90], mirror: true, p: { index: { ...F, mcp: 86, spread: -8 }, middle: { ...F, spread: -2 }, ring: F, pinky: { ...F, mcp: 78 }, thumb: { dir: [-.8, .58, 0], pad: [.7, .7, -.4], mcp: -24, ip: -10 } } },
  call: { ref: 'ref-6.png', turn: [0, -4, -70], p: { index: { mcp: 34, pip: 100, dip: 30, spread: -4 }, middle: { mcp: 30, pip: 104, dip: 30, spread: 0 }, ring: { mcp: 28, pip: 106, dip: 30, spread: 2 }, pinky: { spread: 2, mcp: 0 }, thumb: { dir: [-.7, .7, -.1], pad: [.7, .7, -.4], mcp: -22, ip: -8 } } },
  ok: { ref: 'ref-4.png', turn: [0, 80, 0], p: { index: { spread: 0, mcp: 52, pip: 62, dip: 22 }, middle: { spread: 0, mcp: 20, pip: 6 }, ring: { spread: 2, mcp: 15, pip: 5 }, pinky: { spread: 5, mcp: 15, pip: 5 }, thumb: { dir: [.05, .6, -.78], pad: [.2, .7, .6], mcp: 2, ip: 42 } } },
  wave: { ref: 'ref-3.png', turn: [0, 180, 25], p: { ...flat([-6, 0, 7, 15]), thumb: { dir: [-.6, .8, 0], mcp: -10, ip: -14 } } },
  palms: { ref: 'ref-1.webp', turn: [0, 0, 0], p: { ...flat([5, 9, 16, 25]), thumb: { dir: [-.55, .83, -.02], mcp: -6, ip: -18 } } },
  clap: { ref: 'ref-12.png', hands: [{ turn: [0, 14, 31], mirror: true, p: clap }, { turn: [0, 188, 25], at: [-.026, -.008, -.036], p: clap }] },
  pray: { ref: 'ref-5.png', hands: [{ turn: [0, 76, 9], mirror: true, at: [.031, 0, 0], p: pray }, { turn: [0, -76, -9], at: [-.031, 0, 0], p: pray }] },
  point: { turn: [0, 180, 0], p: { index: { spread: -2 }, middle: F, ring: F, pinky: { ...F, spread: -5 }, thumb: ACROSS } },
  fist: { turn: [0, 180, 0], p: { index: F, middle: F, ring: F, pinky: { ...F, spread: -4 }, thumb: ACROSS } },
  side: { turn: [0, 100, 0], p: { index: F, middle: F, ring: F, pinky: F, thumb: ACROSS } },
  relaxed: { turn: [0, 35, 0], p: { index: { mcp: 18, pip: 22 }, middle: { mcp: 24, pip: 28 }, ring: { mcp: 30, pip: 32 }, pinky: { mcp: 34, pip: 34 }, thumb: { dir: [-.45, .8, -.4], mcp: 10, ip: 10 } } },
  pinch: { turn: [0, 60, 0], p: { index: { spread: 0, mcp: 58, pip: 40, dip: 12 }, middle: { spread: 0, mcp: 62, pip: 50 }, ring: { spread: 0, mcp: 66, pip: 60 }, pinky: { spread: 0, mcp: 68, pip: 66 }, thumb: { dir: [0, .62, -.78], pad: [.2, .7, .6], mcp: 6, ip: 10 } } },
};
