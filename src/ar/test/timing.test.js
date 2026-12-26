import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming } from '../timing.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const squares = (fen) => [...fen.split(' ')[0].replaceAll('/', '')]
  .flatMap((ch) => (/\d/.test(ch) ? Array(Number(ch)).fill(null) : [ch === ch.toUpperCase() ? 'w' : 'b']))
  .map((color) => ({ color, pColor: 1 }));

test('mede da primeira leitura com o lance até a confirmação', () => {
  const timing = createTiming();
  timing.position({ status: 'confirmed', fen: START, history: [] }, 0);
  [START, START, E4, E4, E4].forEach((fen, i) => {
    timing.reading({ t: i * 200, squares: squares(fen), ms: { preprocess: 10, inference: 90 } }, i * 200 + 150);
  });
  timing.position({ status: 'confirmed', fen: E4, history: ['e4'] }, 950);
  const report = timing.report(100);
  assert.match(report, /até confirmar: mediana 550 ms/);
  assert.match(report, /para confirmar: mediana 3 leituras/);
  assert.match(report, /modelo: mediana 100 ms/);
});

test('lance informado à mão não entra na medida', () => {
  const timing = createTiming();
  timing.position({ status: 'confirmed', fen: START, history: [] }, 0);
  timing.reading({ t: 0, squares: squares(START) }, 100);
  timing.position({ status: 'confirmed', fen: E4, history: ['e4'] }, 500);
  assert.match(timing.report(), /até confirmar: sem medidas/);
});
