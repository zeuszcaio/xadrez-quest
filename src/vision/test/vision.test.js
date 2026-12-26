// node --test src/vision/test/*.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, render, exposure, cornerError } from '../sim/render.js';
import { fitH, applyH } from '../homography.js';
import { createMarkerLocator, defaultLayout } from '../markers.js';
import { createBoardLocator, orientByWhiteSide } from '../locator.js';

const size = { width: 640, height: 480 };
const moved = { ...size, eye: [5.5, 15, 11], yaw: 0.03, roll: 0.08 };
const layout = defaultLayout();
const board = scene({ seed: 3, layout });
const hidden = scene({ seed: 3, layout, covered: [0, 1, 2, 3] });

test('homografia recupera uma transformação conhecida', () => {
  const h = [2, 0.1, 30, -0.2, 1.5, 40, 1e-4, 2e-4, 1];
  const src = [[0, 0], [8, 0], [8, 8], [0, 8], [3, 5]];
  const got = fitH(src, src.map((p) => applyH(h, p)));
  const [x, y] = applyH(got, [6, 2]);
  const [u, v] = applyH(h, [6, 2]);
  assert.ok(Math.hypot(x - u, y - v) < 1e-6);
});

test('marcadores acham os cantos na ordem a8, h8, h1, a1', () => {
  const img = render(board, [size]);
  const found = createMarkerLocator({ layout }).locate(img);
  assert.ok(cornerError(found.corners, img.truth) < 0.1);
});

test('calibração aprende marcadores colocados em outro lugar', () => {
  const custom = defaultLayout({ gap: 0.7 });
  const s = scene({ seed: 3, layout: custom });
  const loc = createMarkerLocator();
  const first = render(s, [size]);
  assert.ok(loc.learnLayout(first, first.truth));
  const next = render(s, [moved]);
  assert.ok(cornerError(loc.locate(next).corners, next.truth) < 0.15);
});

test('sem marcadores, acompanha as linhas a partir dos cantos manuais', () => {
  const loc = createBoardLocator({ layout });
  const first = render(hidden, [size]);
  loc.command({ name: 'setCorners', corners: first.truth });
  assert.equal(loc.locate(1, 0, first).source, 'manual');
  for (let k = 1; k <= 4; k++) {
    const img = render(hidden, exposure({ ...size, yaw: 0.03 * k }, 30), { seed: k });
    const res = loc.locate(1 + k, 0, img);
    assert.equal(res.source, 'lines');
    assert.ok(cornerError(res.corners, img.truth) < 0.15);
  }
});

test('perdido devolve null e, de volta ao mesmo lugar, mantém o lado das brancas', () => {
  const loc = createBoardLocator({ layout });
  const first = render(hidden, [size]);
  loc.command({ name: 'setCorners', corners: first.truth });
  loc.locate(1, 0, first);
  const away = render(hidden, [{ ...size, yaw: 1.4 }]);
  for (let k = 0; k < 8; k++) assert.equal(loc.locate(2 + k, 0, away).corners, null);
  const back = loc.locate(20, 0, first);
  assert.ok(cornerError(back.corners, first.truth) < 0.15);
  assert.equal(back.oriented, true);
});

test('acha o tabuleiro sozinho, e setWhiteSide diz qual canto é o a8', () => {
  const loc = createBoardLocator({ layout });
  const img = render(hidden, [size]);
  const found = loc.locate(1, 0, img);
  assert.equal(found.oriented, false);
  // o lado h1-a1 (brancas) é o mais perto da câmera
  const bottom = [0, 1, 2, 3].reduce((a, k) => {
    const y = (e) => found.corners[e][1] + found.corners[(e + 1) % 4][1];
    return y(k) > y(a) ? k : a;
  }, 0);
  loc.command({ name: 'setWhiteSide', frameId: 1, whiteEdge: (bottom + 1) % 4 }); // lado errado, a 90°
  assert.equal(loc.locate(2, 0, img).oriented, false);
  loc.command({ name: 'setWhiteSide', frameId: 1, whiteEdge: bottom });
  const oriented = loc.locate(3, 0, img);
  assert.equal(oriented.oriented, true);
  assert.ok(cornerError(oriented.corners, img.truth) < 0.15);
});

test('setWhiteSide gira os cantos e recalibrate esquece o lado', () => {
  const c = ['a8', 'h8', 'h1', 'a1'];
  assert.deepEqual(orientByWhiteSide(c, 2), c); // o lado h1-a1 é o das brancas
  assert.deepEqual(orientByWhiteSide(['h1', 'a1', 'a8', 'h8'], 0), c);
  const loc = createBoardLocator({ layout });
  const img = render(hidden, [size]);
  loc.command({ name: 'setCorners', corners: img.truth });
  loc.locate(1, 0, img);
  loc.command({ name: 'recalibrate', target: 'image' });
  assert.equal(loc.locate(2, 0, img).oriented, false);
});

test('stable: parado sim; em movimento ou com mão na frente, não', () => {
  const loc = createBoardLocator({ layout });
  const still = render(hidden, [size]);
  loc.command({ name: 'setCorners', corners: still.truth });
  const read = (img, k) => loc.locate(k, 0, img).stable;
  assert.equal(read(still, 1), false);
  read(still, 2);
  assert.equal(read(still, 3), true);
  // cabeça virando
  assert.equal(read(render(hidden, [{ ...size, yaw: 0.04 }]), 4), false);
  for (let k = 5; k < 8; k++) read(still, k);
  assert.equal(read(still, 8), true);
  // "mão": mancha sobre o meio do tabuleiro
  const [cx, cy] = [0, 1].map((i) => still.truth.reduce((s, p) => s + p[i], 0) / 4);
  const data = new Uint8ClampedArray(still.data);
  for (let y = 0; y < still.height; y++) for (let x = 0; x < still.width; x++) {
    if (Math.hypot(x - cx, y - cy) < 60) data.fill(110, (y * still.width + x) * 4, (y * still.width + x) * 4 + 3);
  }
  const hand = { ...still, data };
  for (let k = 9; k < 14; k++) assert.equal(read(hand, k), false, `quadro ${k}`);
});
