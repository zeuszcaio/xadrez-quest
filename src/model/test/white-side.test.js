import test from 'node:test';
import assert from 'node:assert/strict';
import { createColorReader, fenColors, orientCorners, rotateToEdge } from '../color-reader.js';
import { homography } from '../geometry.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const image = [[10, 12], [90, 8], [110, 95], [5, 100]]; // sentido horário
const at = (H, u, v) => [0, 1].map((r) => (
  (H[r][0] * u + H[r][1] * v + H[r][2]) / (H[2][0] * u + H[2][1] * v + H[2][2])
));
const centers = (k) => {
  const H = homography(orientCorners(image, k));
  return Array.from({ length: 64 }, (_, s) => at(H, (s % 8) + 0.5, Math.floor(s / 8) + 0.5));
};

test('whiteEdge k: corners[k] é h1 e corners[k+1] é a1', () => {
  for (let k = 0; k < 4; k++) {
    const [, , h1, a1] = orientCorners(image, k);
    assert.deepEqual([h1, a1], [image[k], image[(k + 1) % 4]]);
  }
});

test('rotateToEdge acompanha a mesma casa física', () => {
  const base = centers(0);
  for (let k = 0; k < 4; k++) {
    const rotated = rotateToEdge(base, k);
    centers(k).forEach((p, s) => assert.ok(Math.hypot(p[0] - rotated[s][0], p[1] - rotated[s][1]) < 1e-6));
  }
});

test('acha o lado das brancas e não responde sem folga', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  const probs = (colors) => {
    const p = new Float32Array(64 * 3);
    colors.forEach((c, s) => { p[s * 3 + c] = 1; });
    return p;
  };
  assert.equal(reader.whiteSide(probs(start)), null); // sem posição
  reader.position({ mode: 'game', status: 'uncertain', history: [], fen: START });
  for (let k = 0; k < 4; k++) {
    // o que se lê com o lado 0 quando as brancas estão no lado k
    const seen = rotateToEdge(start, (4 - k) % 4);
    assert.equal(reader.whiteSide(probs(seen)).whiteEdge, k);
  }
  assert.equal(reader.whiteSide(probs(Array(64).fill(0))), null);
});
