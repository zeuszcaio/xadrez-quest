// Impossible move: "invalid move" warning on both squares, without becoming a lost sequence.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Chess } from '../vendor/chess.js/chess.js';
import { GameTracker } from '../game.js';
import { START_FEN } from '../board.js';
import { colorReading } from '../mock.js';

const MS = 150;
const placement = (fen) => fen.split(' ')[0];
const START = placement(START_FEN);

function table() {
  const game = new GameTracker();
  let frameId = 0;
  const see = (board, n) => {
    for (let k = 0; k < n; k++) {
      frameId++;
      game.push(colorReading(board, { frameId, t: frameId * MS }));
    }
    return game.state();
  };
  see(START, 14);
  return { game, see };
}

// Pawn from e2 to e5: three squares at once.
const E2_E5 = 'rnbqkbnr/pppppppp/8/4P3/8/8/PPPP1PPP/RNBQKBNR';

test('peça numa casa onde não pode ir: avisa, e o jogo segue quando ela volta', () => {
  const { game, see } = table();
  let state = see(E2_E5, 30); // well beyond the "lost the sequence" time
  assert.deepEqual(state.invalid, { from: 'e2', to: 'e5', wrongTurn: false });
  assert.equal(state.lost, false);
  assert.match(state.reason, /Lance inválido: volte a peça de e5 para e2/);
  state = see(START, 14);
  assert.equal(state.status, 'confirmed');
  assert.equal(state.invalid, null);
  assert.deepEqual(game.history, []);
});

test('se a peça vai para uma casa válida em vez de voltar, o lance entra', () => {
  const { game, see } = table();
  see(E2_E5, 20);
  const chess = new Chess();
  chess.move('e4');
  const state = see(placement(chess.fen()), 14);
  assert.deepEqual(game.history, ['e4']);
  assert.equal(state.invalid, null);
});

test('mover peça de quem não é a vez é avisado como tal', () => {
  const { see } = table();
  const state = see('rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR', 20);
  assert.deepEqual(state.invalid, { from: 'e7', to: 'e5', wrongTurn: true });
});

test('roque pela metade (só o rei) não é lance inválido', () => {
  const { game, see } = table();
  const chess = new Chess();
  for (const san of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']) {
    chess.move(san);
    see(placement(chess.fen()), 14);
  }
  const kingOnly = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1'.replace('RNBQ1RK1', 'RNBQ2KR');
  const state = see(kingOnly, 20);
  assert.equal(state.invalid, null);
  chess.move('O-O');
  see(placement(chess.fen()), 14);
  assert.equal(game.history.at(-1), 'O-O');
});

test('várias peças fora do lugar continuam sendo sequência perdida', () => {
  const { see } = table();
  const state = see('rnbqkbnr/pppppppp/8/4PP2/8/8/PPPP2PP/RNBQKBNR', 30);
  assert.equal(state.invalid, null);
  assert.equal(state.lost, true);
});
