// Parity with Python: parity.json comes from ml/tests/make_fixture.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projection, CROP_W, CROP_H } from '../geometry.js';
import { boardTensor } from '../preprocess.js';
import { boardReading, CLASSES } from '../reading.js';

const fixture = JSON.parse(readFileSync(new URL('./parity.json', import.meta.url)));

test('projeção e recortes iguais aos do Python', () => {
  const { width, height, corners, samples } = fixture;
  projection(corners, width, height).forEach((row, i) => row.forEach((v, j) => {
    assert.ok(Math.abs(v - fixture.projection[i][j]) < 1e-6 * (1 + Math.abs(v)));
  }));
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rgba.set([(x * 3 + y) % 256, (y * 5) % 256, (x * y) % 256, 255], (y * width + x) * 4);
    }
  }
  const tensor = boardTensor(rgba, width, height, corners);
  for (const [s, c, y, x, expected] of samples) {
    const got = Math.round(tensor[((s * 4 + c) * CROP_H + y) * CROP_W + x] * 255);
    const want = c === 3 ? (expected ? 255 : 0) : expected;
    assert.ok(Math.abs(got - want) <= 1, `casa ${s} canal ${c} (${x},${y}): ${got} != ${want}`);
  }
});

test('modelo de cor: color/pColor e tipo null', () => {
  const probs = new Float32Array(64 * 3);
  for (let s = 0; s < 64; s++) probs[s * 3] = 1;
  probs.set([0.05, 0.9, 0.05], 60 * 3);
  probs.set([0.1, 0.1, 0.8], 4 * 3);
  const { squares } = boardReading(probs, 1, 2);
  assert.equal(squares[60].color, 'w');
  assert.equal(squares[4].color, 'b');
  assert.equal(squares[0].color, null);
  assert.equal(squares[60].piece, null);
  assert.ok(Math.abs(squares[60].pColor - 0.9) < 1e-6);
});

test('BoardReading no formato das interfaces', () => {
  const probs = new Float32Array(64 * CLASSES.length);
  for (let s = 0; s < 64; s++) probs[s * CLASSES.length] = 1;
  probs[60 * CLASSES.length] = 0.1;
  probs[60 * CLASSES.length + 6] = 0.9;
  const reading = boardReading(probs, 4, 123);
  assert.equal(reading.type, 'boardReading');
  assert.equal(reading.squares.length, 64);
  assert.equal(reading.squares[60].piece, 'K');
  assert.equal(reading.squares[60].color, 'w');
  assert.equal(reading.squares[0].piece, null);
});
