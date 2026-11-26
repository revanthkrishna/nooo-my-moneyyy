#!/usr/bin/env node
/* Writes the storyboard frames and the pose sheet as SVG files into design/out/. */
'use strict';

const fs = require('fs');
const path = require('path');
const R = require('../src/art/rig.js');
const POSES = require('../src/art/poses.js');
const SC = require('../src/art/scene.js');
const FRAMES = require('./frames.js');

const out = path.join(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });

for (const f of FRAMES) {
  fs.writeFileSync(path.join(out, f.key + '.svg'), SC.scene(f.state, { id: f.key }));
}

// Pose sheet: the key hand drawings, large.
const cells = [
  ['Taking hand · arrives', R.hand(POSES.taker.relaxed).svg],
  ['Taking hand · open to receive', R.hand(POSES.taker.open).svg],
  ['Taking hand · grasp', R.hand(Object.assign({}, POSES.taker.grasp, { between: R.group('translate(70 -2) rotate(84) scale(.92)', R.noteStack(3, 0.8)) })).svg],
  ['Top hand · reaching', R.hand(POSES.giver.ready).svg],
  ['Top hand · pinch', R.hand(POSES.giver.pinch).svg],
  ['Top hand · let go', R.hand(POSES.giver.release).svg],
  ['Wallet hand', R.hand(Object.assign({}, POSES.wallet.hold, { between: R.group('translate(44 0) scale(.82)', R.wallet(4)) })).svg],
];
const CW = 300;
const CH = 230;
let sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${CW * 4}" height="${CH * 2}" viewBox="0 0 ${CW * 4} ${CH * 2}"><rect width="100%" height="100%" fill="#FFFFFF"/>`;
cells.forEach(([, svg], i) => {
  const x = (i % 4) * CW;
  const y = Math.floor(i / 4) * CH;
  sheet += `<g transform="translate(${x + 40} ${y + 112}) scale(1.8)">${svg}</g>`;
});
sheet += '</svg>';
fs.writeFileSync(path.join(out, 'poses.svg'), sheet);
fs.writeFileSync(path.join(out, 'poses.json'), JSON.stringify(cells.map(([t]) => t)));
console.log('wrote', FRAMES.length + 1, 'files to', out);
