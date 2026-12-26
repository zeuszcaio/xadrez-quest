// Respostas rápidas: o adversário joga antes de o primeiro lance ser confirmado.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Chess } from '../vendor/chess.js/chess.js';
import { GameTracker } from '../game.js';
import { createChess } from '../index.js';
import { START_FEN, squareName } from '../board.js';
import { colorReading } from '../mock.js';

const MS = 150; // intervalo entre leituras

function table(fen) {
  const game = new GameTracker();
  if (fen) assert.equal(game.start(fen), null);
  let frameId = 0;
  const see = (placement, n, covered = []) => {
    const override = Object.fromEntries(covered.map((square) => [square, [null, 0]]));
    for (let k = 0; k < n; k++) {
      frameId++;
      game.push(colorReading(placement.split(' ')[0], { frameId, t: frameId * MS, override }));
    }
    return game.state();
  };
  see(game.fen, 14);
  return { game, see };
}

const OPERA = ('e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 ' +
  'Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#').split(' ');

test('cada resposta em menos de 1 s: a partida inteira é registrada na ordem', () => {
  const { game, see } = table();
  const chess = new Chess();
  for (const san of OPERA) {
    chess.move(san);
    see(chess.fen(), 4); // 600 ms com as peças paradas
    assert.equal(game.history.at(-1), san, game.state().reason ?? san);
  }
  assert.deepEqual(game.history, OPERA);
});

test('dois lances que nunca foram vistos separados', () => {
  const { game, see } = table();
  const chess = new Chess();
  for (let i = 0; i + 1 < OPERA.length; i += 2) {
    chess.move(OPERA[i]);
    chess.move(OPERA[i + 1]);
    let state = see(chess.fen(), 20);
    if (state.status !== 'confirmed') {
      // Ambíguo: a sequência certa tem de estar entre as opções, e o toque a aplica.
      const index = state.choices.findIndex((c) => c.san === `${OPERA[i]} ${OPERA[i + 1]}`);
      assert.ok(index >= 0, `${OPERA[i]} ${OPERA[i + 1]}: ${state.reason} ${state.options}`);
      assert.equal(game.chooseOption(index), true);
      state = see(chess.fen(), 2);
    }
    assert.deepEqual(game.history, OPERA.slice(0, i + 2));
  }
});

test('posição do meio vista por um instante desempata a ordem', () => {
  const { game, see } = table();
  const chess = new Chess();
  for (const san of ['e4', 'e5', 'Nf3']) {
    chess.move(san);
    see(chess.fen(), 2); // curto demais para confirmar na hora
  }
  see(chess.fen(), 20);
  assert.deepEqual(game.history, ['e4', 'e5', 'Nf3']);
});

test('três lances com mais de uma ordem possível: pergunta, não adivinha', () => {
  const { game, see } = table();
  const state = see('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R', 30);
  assert.equal(state.lost, true);
  assert.ok(state.choices.length > 1, String(state.options));
  assert.match(state.reason, /Perdi a sequência\. Casas diferentes/);
  assert.deepEqual(game.history, []);
  assert.equal(game.chooseOption(state.options.indexOf('e4 e5 Nf3')), true);
  assert.deepEqual(game.history, ['e4', 'e5', 'Nf3']);
});

test('peça arrastada com pausa e resposta logo depois: duas histórias possíveis, pergunta', () => {
  const { game, see } = table('1k6/7p/8/8/8/8/8/3QK3 w - - 0 1');
  see('1k6/7p/8/8/8/8/4Q3/4K3', 4);   // parou em e2 a caminho de h5
  assert.deepEqual(game.history, ['Qe2']);
  const state = see('1k6/8/7p/7Q/8/8/8/4K3', 30);    // chegou a h5 e as pretas jogaram
  assert.ok(state.options.includes('Qh5 h6'), String(state.options));
  assert.deepEqual(game.history, ['Qe2']); // nada aplicado na dúvida
});

test('casa coberta que distingue dois lances: espera em vez de escolher', () => {
  const { game, see } = table('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
  const long = '4k3/8/8/8/8/8/8/2KR4';
  see(long, 30, ['a1', 'e1', 'c1']); // só se vê a torre chegar a d1
  assert.deepEqual(game.history, []);
});

test('perdido sem sequência: avisa, mantém a posição e continua de onde a câmera vê', () => {
  const chess = createChess({ engine: { analyze: async () => null, cancel() {}, destroy() {} }, storage: null });
  let frameId = 0;
  const see = (placement, n) => {
    for (let k = 0; k < n; k++) chess.handle(colorReading(placement, { frameId: ++frameId, t: frameId * MS }));
  };
  see(START_FEN.split(' ')[0], 14);
  const far = 'rnbqkbnr/pppppppp/8/8/PPPP4/8/4PPPP/RNBQKBNR'; // quatro lances só das brancas
  see(far, 30);
  let position = chess.position;
  assert.equal(position.lost, true);
  assert.deepEqual([...position.uncertain].sort(), ['a2', 'a4', 'b2', 'b4', 'c2', 'c4', 'd2', 'd4']);
  assert.ok(position.fen.startsWith(START_FEN.split(' ')[0]), 'a posição não é apagada');
  chess.handle({ type: 'command', name: 'continueFromBoard' });
  position = chess.position;
  assert.equal(position.status, 'confirmed');
  assert.equal(position.lost, false);
  assert.equal(position.fen.split(' ')[0], far);
  assert.equal(position.turn, 'b');
});

test('a posição adotada sobrevive à retomada', () => {
  const { game, see } = table();
  const far = 'rnbqkbnr/pppppppp/8/8/PPPP4/8/4PPPP/RNBQKBNR';
  see(far, 30);
  assert.equal(game.continueFromBoard(), null);
  const next = new GameTracker();
  assert.equal(next.restore(game.save()), true);
  assert.equal(next.fen, game.fen);
});

test('o FEN enviado ao motor tem vez, roque e en passant certos', () => {
  const { game, see } = table();
  const chess = new Chess();
  for (const san of 'e4 Nf6 e5 d5'.split(' ')) { chess.move(san); see(chess.fen(), 4); }
  assert.equal(game.fen.split(' ').slice(1, 4).join(' '), 'w KQkq d6');
  for (const san of 'Nf3 a6 Be2 a5 O-O'.split(' ')) { chess.move(san); see(chess.fen(), 4); }
  assert.equal(game.fen.split(' ').slice(0, 4).join(' '), chess.fen().split(' ').slice(0, 4).join(' '));
});

test('mão que passou pelas casas do lance: duas leituras bastam, sem ignorar as outras 62', () => {
  const { game, see } = table();
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';
  game.hand({ state: 'left', squares: ['e2', 'e4'] });
  see(e4, 2);
  assert.deepEqual(game.history, ['e4']);
  game.hand({ state: 'left', squares: ['a2'] });          // mão em outro lugar: caminho normal
  see('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR', 2);
  assert.deepEqual(game.history, ['e4']);
  see('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR', 2);
  assert.deepEqual(game.history, ['e4', 'e5']);
});
