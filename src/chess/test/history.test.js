import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_KEY, createChess } from '../index.js';
import { START_FEN, squareIndex } from '../board.js';
import { squareXY } from '../panel.js';
import { colorReading } from '../mock.js';

const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
const E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR';
const engine = { analyze: async () => null, cancel() {}, destroy() {} };

function memory(initial) {
  const items = new Map(initial === undefined ? [] : [[SAVE_KEY, initial]]);
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
}

function open(storage) {
  const sent = [];
  const chess = createChess({ engine, storage, onMessage: (m) => sent.push(m) });
  let frame = 0;
  let t = 0;
  const see = (placement, n = 20, options = {}) => {
    for (let i = 0; i < n; i++) chess.handle(colorReading(placement.split(' ')[0], { ...options, frameId: ++frame, t: t += 100 }));
    return chess.position;
  };
  const command = (name, data) => chess.handle({ type: 'command', t: 0, name, ...data });
  const tap = (square) => {
    const [x, y] = squareXY(squareIndex(square), false);
    chess.select(x + 50, y + 50);
  };
  const saved = () => JSON.parse(storage.getItem(SAVE_KEY));
  return { chess, see, command, tap, saved, sent };
}

test('salva a cada lance e retoma depois de recarregar', () => {
  const storage = memory();
  const first = open(storage);
  assert.equal(storage.getItem(SAVE_KEY), null, 'abrir não grava nada');
  first.see(START_FEN);
  first.see(E4);
  assert.deepEqual(first.saved().moves, ['e2e4']);
  first.see(E5);
  assert.deepEqual(first.saved(), {
    version: 1, startFen: START_FEN, moves: ['e2e4', 'e7e5'], turn: 'w', corrections: [], orientation: 'white',
  });

  const again = open(storage);
  // Holds before any reading: the Model needs a confirmed position to calibrate.
  assert.deepEqual([again.chess.position.history, again.chess.position.status], [['e4', 'e5'], 'confirmed']);
  assert.equal(again.sent.at(-1).type, 'position');
  assert.equal(again.see(E5).status, 'confirmed');
  assert.deepEqual(again.see('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R').history, ['e4', 'e5', 'Nf3']);
  again.command('undoMove');
  assert.deepEqual(again.saved().moves, ['e2e4', 'e7e5']);
});

test('tabuleiro diferente do salvo: mostra as casas', () => {
  const storage = memory();
  const first = open(storage);
  first.see(START_FEN);
  first.see(E4);
  const again = open(storage);
  const position = again.see(START_FEN);
  assert.equal(position.status, 'uncertain');
  assert.deepEqual(position.uncertain.sort(), ['e2', 'e4']);
});

test('correções entram no salvo e somem quando o lance é desfeito', () => {
  const storage = memory();
  const first = open(storage);
  const missing = 'rnbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  first.command('setPiece', { square: 'd7', piece: null });
  first.see(missing);
  first.see('rnbqkbnr/ppp1pppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR');
  first.command('setPiece', { square: 'h7', piece: null });
  assert.deepEqual(first.saved().corrections, [{ ply: 0, square: 'd7', piece: null }, { ply: 1, square: 'h7', piece: null }]);
  const again = open(storage);
  assert.equal(again.chess.position.fen, first.chess.position.fen);
  again.command('undoMove');
  assert.deepEqual(again.saved().corrections, [{ ply: 0, square: 'd7', piece: null }]);
  assert.ok(again.chess.position.fen.startsWith(missing));
});

test('arquivo salvo de versão desconhecida ou quebrado é ignorado', () => {
  for (const junk of ['{', '{"version":99,"moves":[]}', '{"version":1,"startFen":"x","moves":[],"corrections":[]}',
    `{"version":1,"startFen":"${START_FEN}","moves":["e2e5"],"corrections":[]}`, 'null', '7']) {
    const storage = memory(junk);
    const game = open(storage);
    assert.deepEqual(game.chess.position.history, []);
    assert.equal(storage.getItem(SAVE_KEY), junk, 'não apaga o que não entende ao abrir');
  }
  const broken = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('cheio'); } };
  const game = open(broken);
  game.see(START_FEN);
  assert.deepEqual(game.see(E4).history, ['e4']);
});

test('nova partida com lances pede um segundo toque e substitui a salva', () => {
  const storage = memory();
  const game = open(storage);
  game.see(START_FEN);
  game.see(E4);
  const [x, y] = [1000, 460]; // "Nova partida" (new game) button
  game.chess.select(x, y);
  assert.deepEqual(game.chess.position.history, ['e4']);
  game.chess.select(x, y);
  assert.deepEqual(game.chess.position.history, []);
  assert.deepEqual(game.saved().moves, []);
  assert.deepEqual(open(storage).chess.position.history, []);
});

test('casas cobertas mantêm o último valor confirmado', () => {
  const game = open(memory());
  game.see(START_FEN);
  const covered = Object.fromEntries(['a1', 'b1', 'c1', 'd1', 'a2', 'b2', 'c2', 'd2'].map((s) => [s, [null, 0]]));
  assert.equal(game.see(START_FEN, 30, { override: covered }).status, 'confirmed');
  assert.deepEqual(game.see(E4, 30, { override: covered }).history, ['e4']);
  // The destination square covered: no way to know, the move waits.
  const hidden = { e5: [null, 0] };
  assert.deepEqual(game.see(E5, 30, { override: hidden }).history, ['e4']);
  assert.deepEqual(game.see(E5).history, ['e4', 'e5']);
});

test('sem ver o tabuleiro, casas cobertas não calibram a partida', () => {
  const game = open(memory());
  const all = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`${'abcdefgh'[i % 8]}${8 - (i >> 3)}`, [null, 0]]));
  assert.equal(game.see(START_FEN, 20, { override: all }).status, 'uncertain');
});
