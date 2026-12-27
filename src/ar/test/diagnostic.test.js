import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnostic, cropPlan } from '../diagnostic.js';

const corners = [[400, 300], [800, 300], [850, 700], [350, 700]];
const up = corners.map(() => [0, -40]);

test('o recorte cobre o tabuleiro e a altura das peças, e pouco além', () => {
  const plan = cropPlan(corners, up, 1280, 960);
  assert.ok(plan.x > 280 && plan.x <= 350);
  assert.ok(plan.y < 200 && plan.y > 140);
  assert.ok(plan.x + plan.w < 920 && plan.y + plan.h < 760);
});

test('guarda o botão e os últimos problemas, com contorno no recorte e as 64 casas', () => {
  const diagnostic = createDiagnostic({ render: () => 'data:' });
  assert.equal(diagnostic.save(), false);
  let closed = 0;
  const image = () => ({ width: 1280, height: 960, close: () => closed++ });
  const squares = Array(64).fill({ color: 'w', pColor: 0.9 });
  for (const frameId of [1, 2]) {
    diagnostic.corners({ frameId, corners, source: 'lines', stable: true, oriented: true, view: { up } });
    diagnostic.reading({ frameId, squares }, image());
  }
  assert.equal(closed, 1); // only the frame of the last reading is kept
  for (let i = 0; i < 7; i++) diagnostic.problem(`p${i}`);
  assert.equal(diagnostic.save(), true);
  const file = JSON.parse(diagnostic.file({ report: 'r' }));
  assert.equal(file.problems.length, 5);
  assert.equal(file.saved.squares.length, 64);
  assert.equal(file.saved.contour.source, 'lines');
  assert.ok(file.saved.contour.corners.every(([x, y]) => x >= 0 && y >= 0 && x <= file.saved.crop.w && y <= file.saved.crop.h));
});
