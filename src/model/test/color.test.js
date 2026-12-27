import test from 'node:test';
import assert from 'node:assert/strict';
import { createColorReader, fenColors } from '../color-reader.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const corners = [[0, 0], [320, 0], [320, 320], [0, 320]]; // seen from above

// Flat board: green and white squares, pieces as yellow and black discs.
function draw(colors, light = 1) {
  const rgba = new Uint8ClampedArray(320 * 320 * 4);
  for (let y = 0; y < 320; y++) {
    for (let x = 0; x < 320; x++) {
      const s = Math.floor(y / 40) * 8 + Math.floor(x / 40);
      const dark = (Math.floor(y / 40) + Math.floor(x / 40)) % 2 === 1;
      let rgb = dark ? [35, 105, 62] : [215, 212, 190];
      if (colors[s] && (x % 40 - 20) ** 2 + (y % 40 - 20) ** 2 < 100) rgb = colors[s] === 1 ? [205, 150, 45] : [42, 40, 36];
      const noise = ((x * 7 + y * 13) % 9) - 4;
      rgba.set([...rgb.map((v) => v * light + noise), 255], (y * 320 + x) * 4);
    }
  }
  return rgba;
}

// Fake, neutral classifier: the calibration decides.
const flat = () => new Float32Array(64 * 3).fill(1 / 3);
const truth = (colors) => {
  const p = new Float32Array(64 * 3);
  colors.forEach((c, s) => { p[s * 3 + c] = 1; });
  return p;
};
const colorsOf = (probs) => Array.from({ length: 64 }, (_, s) => {
  const row = probs.slice(s * 3, s * 3 + 3);
  return row.indexOf(Math.max(...row));
});
const position = { type: 'position', mode: 'game', status: 'confirmed', history: [], fen: START };

test('só lê depois de calibrar e acompanha um lance com outra luz', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  assert.equal(reader.read(draw(start), 320, 320, corners, truth(start)), null); // no position
  reader.position(position);
  assert.equal(reader.read(draw(start), 320, 320, corners, truth(start)), null);
  assert.equal(reader.read(draw(start), 320, 320, corners, truth(start)), null);
  assert.deepEqual(colorsOf(reader.read(draw(start), 320, 320, corners, truth(start))), start);
  const moved = [...start];
  moved[36] = 1; // e4
  moved[52] = 0; // e2
  assert.deepEqual(colorsOf(reader.read(draw(moved, 0.85), 320, 320, corners, flat())), moved);
});

test('sem calibração possível, segue só com o classificador', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  const blank = draw(Array(64).fill(0));
  reader.position(position);
  for (let i = 0; i < 8; i++) assert.equal(reader.read(blank, 320, 320, corners, truth(start)), null);
  assert.deepEqual(colorsOf(reader.read(blank, 320, 320, corners, truth(start))), start);
});

test('descarta quando mudam casas demais para um lance', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  reader.position(position);
  for (let i = 0; i < 3; i++) reader.read(draw(start), 320, 320, corners, truth(start));
  assert.equal(reader.calibrated, true);
  assert.equal(reader.read(draw(Array(64).fill(0)), 320, 320, corners, flat()), null);
});

test('voltar ao começo com a peça ainda fora não recalibra nem trava', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  reader.position(position);
  for (let i = 0; i < 3; i++) reader.read(draw(start), 320, 320, corners, truth(start));
  const moved = [...start];
  moved[36] = 1;
  moved[52] = 0;
  reader.position(position); // undid the 1st move
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(colorsOf(reader.read(draw(moved), 320, 320, corners, truth(moved))), moved);
  }
  assert.equal(reader.calibrated, true);
});

test('casa coberta sai com pColor 0 e não conta como mudança', () => {
  const reader = createColorReader();
  const start = fenColors(START);
  reader.position(position);
  for (let i = 0; i < 3; i++) reader.read(draw(start), 320, 320, corners, truth(start));
  const hand = start.map((c, s) => (s >= 48 ? 0 : c)); // ranks 1 and 2 covered
  const names = Array.from({ length: 16 }, (_, i) => 'abcdefgh'[i % 8] + (i < 8 ? 2 : 1));
  const probs = reader.read(draw(hand), 320, 320, corners, truth(hand), names);
  assert.equal(Math.max(...probs.slice(48 * 3)), 0);
  assert.deepEqual(colorsOf(probs).slice(0, 48), start.slice(0, 48));
});

test('calibração guardada vale ao retomar no meio da partida', () => {
  let saved = null;
  const first = createColorReader({ save: (c) => { saved = c; } });
  const start = fenColors(START);
  first.position(position);
  for (let i = 0; i < 3; i++) first.read(draw(start), 320, 320, corners, truth(start));
  assert.ok(saved);
  const resumed = createColorReader({ saved: JSON.parse(JSON.stringify(saved)) });
  resumed.position({ ...position, history: ['e4'] });
  // the first frame already comes out, without calibrating again
  assert.deepEqual(colorsOf(resumed.read(draw(start), 320, 320, corners, truth(start))), start);
});
