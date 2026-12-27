import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAngles } from '../angles.js';
import { boardView, CAMERA_PRIOR } from '../calibration.js';

const board = { x: 0, y: 0, z: 0, angle: 0.5, size: 0.4 };
const camera = { ...CAMERA_PRIOR, tx: 0, ty: 0, tz: 0, pitch: 0 };

// Head at `elevation` degrees, on the `azimuth` side of the board, looking at the center.
function pose(azimuth, elevation) {
  const a = azimuth * Math.PI / 180 + board.angle, e = elevation * Math.PI / 180;
  const p = [Math.sin(a) * Math.cos(e) * 0.6, Math.sin(e) * 0.6, Math.cos(a) * Math.cos(e) * 0.6];
  const [sy, cy, sx, cx] = [Math.sin(a / 2), Math.cos(a / 2), Math.sin(-e / 2), Math.cos(-e / 2)];
  return { p, q: [cy * sx, sy * cx, -sy * sx, cy * cx] };
}

test('boardView devolve o lado, a altura e a direção da altura na imagem', () => {
  const view = boardView(board, pose(25, 50), camera, 1280, 960);
  assert.ok(Math.abs(view.azimuth - 25) < 0.01);
  assert.ok(Math.abs(view.elevation - 50) < 0.01);
  for (const [, dy] of view.up) assert.ok(dy < 0); // up in the image
});

test('anota o problema no ângulo em relação à calibração das cores', () => {
  const angles = createAngles(null);
  const position = (extra) => ({ history: [], status: 'confirmed', corrected: [], ...extra });
  angles.corners({ frameId: 1, view: boardView(board, pose(0, 50), camera, 1280, 960) });
  angles.reading({ frameId: 1 }, true, 0);
  angles.position(position(), 0);
  angles.corners({ frameId: 2, view: boardView(board, pose(24, 47), camera, 1280, 960) });
  angles.reading({ frameId: 2 }, false, 1000);
  angles.position(position({ lost: true, status: 'uncertain', uncertain: ['e4'] }), 2000);
  const report = angles.report();
  assert.match(report, /20° a 30°: 1 leituras, 0 lances, 1 problemas/);
  assert.match(report, /perdeu a sequência.*e4.*lado \+24°, altura -3°/);
});
