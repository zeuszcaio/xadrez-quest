import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Chess } from '../vendor/chess.js/chess.js';
import { GameTracker } from '../game.js';
import { createChess } from '../index.js';
import { START_FEN, fromPlacement, squareIndex, squareName, toPlacement } from '../board.js';
import { squareXY } from '../panel.js';
import { colorReading } from '../mock.js';

// Seeded generator, so the noise is always the same.
function random(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function setup(fen, { noise = 0, seed = 1, stuck = {} } = {}) {
  const game = new GameTracker();
  if (fen) assert.equal(game.start(fen), null);
  const rand = random(seed);
  let frameId = 0;
  const see = (placement, n = 14) => {
    for (let k = 0; k < n; k++) {
      const override = {};
      for (let i = 0; i < 64; i++) {
        if (rand() < noise) override[squareName(i)] = [[null, 'P', 'p'][Math.floor(rand() * 3)], 0.4 + 0.6 * rand()];
      }
      for (const [square, piece] of Object.entries(stuck)) override[square] = [piece, 0.9];
      game.push(colorReading(placement.split(' ')[0], { frameId: ++frameId, override }));
    }
    return game.state();
  };
  return { game, see };
}

// The intermediate states of a move made by hand: captured piece leaves, piece lifts, piece lands,
// and in castling the rook goes last.
function stages(move) {
  const board = fromPlacement(move.before);
  const after = fromPlacement(move.after);
  const out = [];
  const put = (square, piece) => { board[squareIndex(square)] = piece; out.push(toPlacement(board)); };
  if (move.captured) put(move.flags.includes('e') ? move.to[0] + move.from[1] : move.to, null);
  put(move.from, null);
  put(move.to, after[squareIndex(move.to)]);
  out.push(toPlacement(after));
  return out;
}

function play(fen, sans, options) {
  const { game, see } = setup(fen, options);
  const chess = new Chess(fen ?? START_FEN);
  see(chess.fen());
  for (const san of sans) {
    const move = chess.move(san);
    for (const step of stages(move).slice(0, -1)) see(step, 9);
    const state = see(move.after);
    assert.equal(state.history.at(-1), move.san, `${san}: ${state.reason}`);
    assert.equal(state.status, 'confirmed', `${san}: ${state.reason}`);
  }
  assert.equal(game.fen.split(' ')[0], chess.fen().split(' ')[0]);
  return { game, see, chess };
}

// Morphy's Opera Game (1858): captures, queenside castling and mate.
const OPERA = ('e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 ' +
  'Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#').split(' ');

test('partida inteira com lances em etapas', () => {
  play(null, OPERA);
});

test('partida inteira com 2% das casas lidas errado a cada quadro', () => {
  for (const seed of [2, 3, 4]) play(null, OPERA, { noise: 0.02, seed });
});

test('roque pequeno, en passant e promoção', () => {
  play(null, 'e4 Nf6 e5 d5 exd6 e6 dxc7 Be7 cxb8=Q O-O Nf3 a6 Bc4 a5 O-O'.split(' '));
});

test('sem ver o tabuleiro não há posição confirmada', () => {
  const { see, game } = setup();
  assert.equal(game.state().status, 'uncertain');
  assert.equal(see(START_FEN).status, 'confirmed');
});

test('a partida começa sem o peão d7', () => {
  const fen = 'rnbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  play(fen, ['e4', 'Qd5', 'exd5']);
});

test('começar pela posição padrão sem o d7: mostra a casa e aceita tirar a peça', () => {
  const { game, see } = setup();
  const missing = 'rnbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  assert.deepEqual(see(missing, 40).uncertain, ['d7']);
  assert.equal(game.setPiece('d7', null), true);
  assert.equal(see(missing).status, 'confirmed');
  assert.deepEqual(game.history, []);
});

test('torre antes do rei no roque vira roque quando o rei chega', () => {
  const { see } = setup('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
  see('4k3/8/8/8/8/8/8/4K2R');
  assert.deepEqual(see('4k3/8/8/8/8/8/8/4KR2').history, ['Rf1']);
  see('4k3/8/8/8/8/8/8/5R2');
  assert.deepEqual(see('4k3/8/8/8/8/8/8/5RK1').history, ['O-O']);
});

test('lance desfeito no tabuleiro e pelo comando', () => {
  const { game, see } = setup();
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
  see(START_FEN);
  assert.deepEqual(see(e4).history, ['e4']);
  assert.deepEqual(see(START_FEN).history, []);
  see(e4);
  game.undoMove();
  // The pieces still show e4: do not detect again.
  const waiting = see(e4, 40);
  assert.deepEqual(waiting.history, []);
  assert.match(waiting.reason, /Volte as peças: e4, e2/);
  see(START_FEN);
  assert.deepEqual(see(e4).history, ['e4']);
});

test('dois lances de uma vez: aplica a única sequência que explica', () => {
  const { game, see } = setup();
  see(START_FEN);
  const state = see('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR', 14);
  assert.equal(state.status, 'confirmed');
  assert.deepEqual(game.history, ['e4', 'e5']);
});

test('casa de chegada em dúvida: pergunta entre as capturas possíveis', () => {
  const fen = '4k3/8/8/2p1p3/3P4/8/8/4K3 w - - 0 1';
  const game = new GameTracker();
  game.start(fen);
  for (let i = 1; i <= 40; i++) {
    game.push(colorReading('4k3/8/8/2p1p3/8/8/8/4K3', {
      frameId: i, override: { c5: [i % 2 ? 'P' : 'p', 0.9], e5: [i % 2 ? 'P' : 'p', 0.9] },
    }));
  }
  const state = game.state();
  assert.equal(state.status, 'uncertain');
  assert.deepEqual([...state.options].sort(), ['dxc5', 'dxe5']);
  assert.equal(game.playMove('d4e5'), true);
});

test('casa sempre mal lida: o usuário informa o lance e a partida segue', () => {
  const { game, see } = setup(null, { stuck: { e4: null } });
  see(START_FEN);
  const state = see('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 40);
  assert.ok(state.options.includes('e4'), String(state.options));
  assert.equal(game.playMove('e2e4'), true);
  assert.equal(see('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR').status, 'confirmed');
  assert.deepEqual(see('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR').history, ['e4', 'e5']);
});

test('promoção: assume dama e o usuário troca', () => {
  const { game, see } = setup('8/P6k/8/8/8/8/7K/8 w - - 0 1');
  see('8/P6k/8/8/8/8/7K/8');
  assert.deepEqual(see('Q7/7k/8/8/8/8/7K/8').history, ['a8=Q']);
  assert.equal(game.playMove('a7a8n'), true);
  assert.deepEqual(game.history, ['a8=N']);
});

test('mão sobre o tabuleiro não vira lance, e fora da vista a posição fica', () => {
  const { game, see } = setup();
  see(START_FEN);
  const state = see('rnbqkbnr/pppppppp/8/8/2pppp2/2pppp2/PPPPPPPP/RNBQKBNR', 40);
  assert.deepEqual([state.status, state.history], ['uncertain', []]);
  see(START_FEN);
  game.push(colorReading(START_FEN.split(' ')[0], { frameId: 9000 }));
  assert.equal(game.state().status, 'confirmed');
});

test('pelas mensagens e pelo painel: dica, lance detectado, toque e voltar', async () => {
  const sent = [];
  const asked = [];
  const engine = {
    analyze: async (fen) => { asked.push(fen); return { fen, from: 'a2', to: 'a3', promotion: null, uci: 'a2a3', san: 'a3', scoreCp: 0, mate: null, depth: 1 }; },
    cancel() {}, destroy() {},
  };
  const chess = createChess({ engine, onMessage: (m) => sent.push(m) });
  let frame = 0;
  const see = async (placement) => {
    for (let i = 0; i < 14; i++) chess.handle(colorReading(placement, { frameId: ++frame }));
    await new Promise((r) => setTimeout(r, 5));
  };
  await see(START_FEN.split(' ')[0]);
  assert.equal(chess.position.mode, 'game');
  assert.equal(chess.hint.positionId, chess.position.positionId);
  sent.length = 0;
  await see('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR');
  assert.equal(sent[0].type, 'clearHint');
  assert.deepEqual(chess.position.history, ['e4']);
  // Opponent's turn: do not calculate.
  assert.equal(chess.hint, null);
  assert.equal(sent[0].reason, 'opponent');
  assert.equal(asked.length, 1);
  chess.handle({ type: 'command', t: 0, name: 'setSide', side: 'b' });
  assert.equal(chess.position.mySide, 'b');
  assert.match(asked.at(-1), / b KQkq /);
  const tap = (square) => {
    const [x, y] = squareXY(squareIndex(square), false);
    assert.ok(chess.select(x + 50, y + 50));
  };
  tap('e7');
  tap('e5');
  assert.deepEqual(chess.position.history, ['e4', 'e5']);
  chess.handle({ type: 'command', t: 1, name: 'undoMove' });
  assert.deepEqual(chess.position.history, ['e4']);
  chess.handle({ type: 'command', t: 2, name: 'startGame', fen: 'rnbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' });
  assert.deepEqual(chess.position.history, []);
  assert.ok(chess.position.fen.startsWith('rnbqkbnr/ppp1pppp'));
});
