// node --test src/vision/test/*.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, render, exposure, cornerError } from '../sim/render.js';
import { fitH, applyH, BOARD_CORNERS } from '../homography.js';
import { createQuality, createHandWatch } from '../stability.js';
import { edgeScore } from '../lines.js';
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

const locked = () => {
  const loc = createBoardLocator({ layout });
  const first = render(hidden, [size]);
  loc.command({ name: 'setCorners', corners: first.truth });
  loc.locate(1, 0, first);
  return { loc, first };
};

function covered(img, radius) {
  const [cx, cy] = [0, 1].map((i) => img.truth.reduce((s, p) => s + p[i], 0) / 4);
  const data = new Uint8ClampedArray(img.data);
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (Math.hypot(x - cx, y - cy) < radius) data.fill(110, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
  }
  return { ...img, data };
}

test('stable: cabeça em movimento continua lendo; borrão forte não', () => {
  const { loc, first } = locked();
  assert.equal(loc.locate(2, 0, first).stable, true);
  const moving = render(hidden, exposure({ ...size, yaw: 0.03 }, 20));
  assert.equal(loc.locate(3, 66, moving).stable, true);
  const smeared = render(hidden, exposure({ ...size, yaw: 0.06 }, 250));
  assert.equal(loc.locate(4, 133, smeared).stable, false);
});

test('mão no meio: o quadro vale, com as casas cobertas na lista', () => {
  const { loc, first } = locked();
  assert.deepEqual(loc.locate(2, 0, first).occluded, []);
  const res = loc.locate(3, 66, covered(first, 60));
  assert.equal(res.stable, true);
  assert.ok(res.occluded.includes('d5') && res.occluded.includes('e4'), res.occluded.join());
  assert.ok(!res.occluded.includes('a1') && !res.occluded.includes('h8'), res.occluded.join());
});

test('boardPrior: refina perto do previsto, já orientado', () => {
  const loc = createBoardLocator({ layout });
  const img = render(hidden, [size]);
  const predicted = img.truth.map(([x, y]) => [x + 9, y - 7]);
  loc.setPrior({ frameId: 1, corners: predicted, sigmaPx: 15 });
  const res = loc.locate(1, 0, img);
  assert.equal(res.source, 'lines');
  assert.equal(res.oriented, true);
  assert.ok(cornerError(res.corners, img.truth) < 0.15);
  assert.ok(Math.abs(res.residualPx - Math.hypot(9, 7)) < 3);
});

test('boardPrior sem tabuleiro à vista devolve o previsto, sem leitura se a previsão é ruim', () => {
  const loc = createBoardLocator({ layout });
  const away = render(hidden, [{ ...size, yaw: 1.4 }]);
  const predicted = render(hidden, [size]).truth;
  loc.setPrior({ frameId: 1, corners: predicted, sigmaPx: 30 });
  const res = loc.locate(1, 0, away);
  assert.deepEqual([res.source, res.oriented, res.stable, res.residualPx], ['pose', true, false, null]);
  assert.deepEqual(res.corners, predicted);
});

test('casas fora da imagem entram em occluded', () => {
  const gray = { width: 400, height: 400, data: new Uint8Array(400 * 400) };
  // tabuleiro de casas de 50 px, com as colunas a e b para fora da borda esquerda
  for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) gray.data[y * 400 + x] = (((x + 100) / 50 | 0) + (y / 50 | 0)) % 2 ? 60 : 200;
  const h = fitH(BOARD_CORNERS, [[-100, 0], [300, 0], [300, 400], [-100, 400]]);
  const { occluded } = createQuality().update(gray, h, 50);
  assert.ok(occluded.includes('a1') && occluded.includes('b8'), occluded.join());
  assert.ok(!occluded.includes('e4'), occluded.join());
});

test('casa escondida solta (peça alta) não é mão; três vizinhas são', () => {
  const h = fitH(BOARD_CORNERS, [[0, 0], [400, 0], [400, 400], [0, 400]]);
  const board = (covered) => ({ width: 400, height: 400, data: Uint8Array.from({ length: 160000 }, (_, k) => {
    const i = (k % 400) / 50 | 0, j = (k / 400 | 0) / 50 | 0;
    return covered.includes(j * 8 + i) ? 130 : (i + j) % 2 ? 60 : 200;
  }) });
  const quality = createQuality();
  quality.update(board([]), h, 50);
  assert.deepEqual(quality.update(board([28]), h, 50).occluded, []);
  assert.deepEqual(quality.update(board([28, 36, 44]), h, 50).occluded, ['e5', 'e4', 'e3']);
});

test('mão guia: over enquanto passa, left uma vez com as casas; peça sozinha não é mão', () => {
  const h = fitH(BOARD_CORNERS, [[0, 0], [400, 0], [400, 400], [0, 400]]);
  const board = (changed) => ({ width: 400, height: 400, data: Uint8Array.from({ length: 160000 }, (_, k) => {
    const i = (k % 400) / 50 | 0, j = (k / 400 | 0) / 50 | 0;
    return changed.includes(j * 8 + i) ? 130 : (i + j) % 2 ? 60 : 200;
  }) });
  const watch = createHandWatch();
  const see = (changed) => watch.update(board(changed), h, []);
  assert.equal(see([]).state, 'none');
  assert.equal(see([52]).state, 'none'); // uma casa só
  see([]);
  assert.equal(see([36, 44, 52]).state, 'over');
  assert.equal(see([]).state, 'over'); // saindo
  assert.equal(see([]).state, 'over');
  const left = see([]);
  assert.deepEqual(left, { state: 'left', squares: ['e4', 'e3', 'e2'] });
  assert.equal(see([]).state, 'none');
});

test('moldura clara com filete escuro não vale como nona fileira', () => {
  // casas de 50 px de (50,50) a (450,450); embaixo, filete escuro no começo de uma moldura clara
  const gray = { width: 500, height: 520, data: new Uint8Array(500 * 520).fill(150) };
  for (let y = 0; y < 520; y++) for (let x = 0; x < 500; x++) {
    const i = Math.floor(x / 50) - 1, j = Math.floor(y / 50) - 1;
    if (i >= 0 && i < 8 && j >= 0 && j < 8) gray.data[y * 500 + x] = (i + j) % 2 ? 60 : 200;
    else if (y >= 450 && y < 500 && x >= 50 && x < 450) gray.data[y * 500 + x] = y < 464 ? 60 : 200;
  }
  const at = (x, y) => fitH(BOARD_CORNERS, [[x, y], [x + 400, y], [x + 400, y + 400], [x, y + 400]]);
  assert.equal(edgeScore(gray, at(50, 50)), 1);
  // uma fileira abaixo (e uma coluna ao lado, para a8 continuar clara) inclui a moldura
  const shifted = at(100, 100);
  assert.ok(edgeScore(gray, shifted) < 0.75);
});
