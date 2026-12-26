import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { Tracker } from '../tracker.js';
import { Engine, ENGINE_URL } from '../engine.js';
import { createChess } from '../index.js';
import { describeUci, illegalReason, sanPt, sentencePt } from '../rules.js';
import { hitTest, squareXY } from '../panel.js';
import { squareIndex, squareName, toPlacement, fromPlacement } from '../board.js';
import { START, reading } from '../mock.js';

const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR';

function feeder(target) {
  let frame = 0;
  return (placement, n = 12, options = {}) => {
    for (let i = 0; i < n; i++) target.push(reading(placement, { ...options, frameId: ++frame }));
      target.state?.();
  };
}

test('FEN e nomes de casas seguem a ordem a8..h1', () => {
  assert.equal(squareName(0), 'a8');
  assert.equal(squareName(63), 'h1');
  assert.equal(squareIndex('e4'), 36);
  assert.equal(toPlacement(fromPlacement(E4)), E4);
});

test('só confirma depois de várias leituras concordando', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START, 7);
  assert.equal(tracker.state().status, 'uncertain');
  feed(START, 1);
  assert.deepEqual(
    { fen: tracker.state().fen, status: tracker.state().status },
    { fen: `${START} w - - 0 1`, status: 'confirmed' },
  );
});

test('uma leitura errada não muda nada; leitura dividida ou fraca deixa a casa em dúvida', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  feed(START, 1, { override: { g1: ['B', 0.9] } });
  assert.equal(tracker.state().status, 'confirmed');
  feed(START, 5, { override: { g1: ['B', 0.9] } });
  assert.deepEqual(tracker.state().uncertain, ['g1']);
  feed(START, 12, { override: { g1: ['N', 0.3] } });
  assert.deepEqual(tracker.state().uncertain, ['g1']);
});

test('a vez começa vazia, o usuário informa e ela passa sozinha depois do lance', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  assert.equal(tracker.state().turn, null);
  tracker.setTurn('w');
  feed(E4, 6, { override: { d2: [null, 0.2], e2: ['P', 0.2] } });
  assert.equal(tracker.state().status, 'uncertain');
  feed(E4);
  assert.equal(tracker.state().fen, `${E4} b - - 0 1`);
});

test('captura em etapas: a vez some no meio e volta quando o lance fecha', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed('4k3/8/8/3p4/4P3/8/8/4K3');
  tracker.setTurn('w');
  feed('4k3/8/8/8/4P3/8/8/4K3'); // peão capturado já retirado
  assert.equal(tracker.state().turn, null);
  feed('4k3/8/8/3P4/8/8/8/4K3');
  assert.equal(tracker.state().turn, 'b');
});

test('mudança que não é lance pergunta a vez de novo', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  tracker.setTurn('w');
  feed('rnbqkbnr/pppppppp/8/8/4P3/3P4/PPP2PPP/RNBQKBNR');
  assert.equal(tracker.state().turn, null);
});

test('roque, en passant e direitos de roque incompatíveis', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed('4k3/3p4/8/4P3/8/8/8/4K2R');
  tracker.setTurn('b');
  tracker.setCastling('KQkq');
  assert.equal(tracker.state().fen.split(' ')[2], 'K');
  feed('4k3/8/8/3pP3/8/8/8/4K2R'); // ...d5
  assert.equal(tracker.state().fen, '4k3/8/8/3pP3/8/8/8/4K2R w K d6 0 1');
  feed('4k3/8/3P4/8/8/8/8/4K2R'); // exd6 en passant
  assert.equal(tracker.state().turn, 'b');
  feed('3k4/8/3P4/8/8/8/8/4K2R');
  feed('3k4/8/3P4/8/8/8/8/5RK1'); // roque
  assert.equal(tracker.state().turn, 'b');
});

test('tabuleiro fora da vista: a posição fica; a primeira leitura diferente põe em dúvida', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  tracker.state();
  feed(START, 1, { t: 10000 });
  assert.equal(tracker.state().status, 'confirmed');
  feed(E4, 1, { t: 10100 });
  assert.equal(tracker.state().status, 'uncertain');
});

test('pausa longa e leituras fora de ordem ou malformadas', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  assert.equal(tracker.push(reading(E4, { frameId: 1 })), false);
  assert.equal(tracker.push({ t: 9999, squares: [] }), false);
  tracker.push(reading(E4, { frameId: 200 }));
  assert.equal(tracker.readings.length, 1);
});

test('correção manual vale até a casa mudar', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START, 12, { override: { g1: ['B', 0.9] } });
  tracker.setPiece('g1', 'N');
  const fixed = tracker.state();
  assert.equal(fixed.fen.split(' ')[0], START);
  assert.deepEqual(fixed.corrected, ['g1']);
  feed('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R'); // o cavalo saiu de g1
  assert.deepEqual(tracker.state().corrected, []);
});

test('correção de peça que o modelo não vê cai quando ela aparece em outra casa', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START, 12, { override: { g1: [null, 0.9] } });
  tracker.setPiece('g1', 'N');
  assert.equal(tracker.state().status, 'confirmed');
  feed('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R');
  assert.deepEqual(tracker.state().corrected, []);
  assert.equal(tracker.state().fen, 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b - - 0 1');
});

test('posições que não podem ser analisadas dizem o motivo', () => {
  assert.match(illegalReason('8/8/8/8/8/8/8/K7 w - - 0 1'), /rei preto/);
  assert.match(illegalReason('P3k3/8/8/8/8/8/8/4K3 w - - 0 1'), /peão/);
  assert.match(illegalReason('4k3/8/8/8/8/8/8/4R2K w - - 0 1'), /xeque/);
  assert.equal(illegalReason(`${START} w - - 0 1`), null);
});

test('lance em português e lance ilegal recusado', () => {
  const fen = `${START} w - - 0 1`;
  const move = describeUci(fen, 'g1f3');
  assert.equal(sanPt(move.san), 'Cf3');
  assert.equal(sentencePt({ fen, ...move }), 'Cavalo de g1 para f3');
  assert.equal(describeUci(fen, 'g1g3'), null);
});

test('o toque no painel acha a casa nas duas orientações', () => {
  for (const flipped of [false, true]) {
    const [x, y] = squareXY(squareIndex('e2'), flipped);
    assert.deepEqual(hitTest(x + 5, y + 5, { flipped, selected: null, position: { corrected: [] } }), { type: 'square', square: 'e2' });
  }
});

// Motor de mentira: responde só quando mandam parar ou quando o teste pede.
function fakeWorker() {
  const sent = [];
  const worker = {
    sent,
    say: (line) => queueMicrotask(() => worker.onmessage({ data: line })),
    postMessage(line) {
      sent.push(line);
      if (line === 'uci') worker.say('uciok');
      if (line === 'isready') worker.say('readyok');
      if (line === 'stop') worker.say('bestmove a2a3');
    },
  };
  return worker;
}

test('pedido novo interrompe o anterior', async () => {
  const worker = fakeWorker();
  const engine = new Engine(() => worker);
  const first = engine.analyze(`${START} w - - 0 1`);
  await new Promise((r) => setTimeout(r, 5));
  const second = engine.analyze(`${E4} b - - 0 1`);
  await new Promise((r) => setTimeout(r, 5));
  worker.say('info depth 9 score cp -20 pv e7e5');
  worker.say('info depth 10 score cp 500 lowerbound');
  worker.say('bestmove e7e5');
  assert.equal(await first, null);
  const hint = await second;
  assert.deepEqual([hint.uci, hint.san, hint.scoreCp, hint.depth], ['e7e5', 'e5', -20, 9]);
});

test('mensagens: ClearHint vem antes, e resultado atrasado não é enviado', async () => {
  const worker = fakeWorker();
  const sent = [];
  const chess = createChess({ mode: 'free', engine: new Engine(() => worker), onMessage: (m) => sent.push(m) });
  const feed = feeder({ push: (r) => chess.handle(r) });
  feed(START);
  assert.ok(!worker.sent.some((l) => l.startsWith('go')), 'sem vez não calcula');
  assert.equal(sent.findLast((m) => m.type === 'clearHint').reason, 'noTurn');
  chess.handle({ type: 'command', t: 1, name: 'setTurn', turn: 'w' });
  await new Promise((r) => setTimeout(r, 5));
  sent.length = 0;
  feed(E4);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent[0].type, 'clearHint');
  assert.ok(!sent.some((m) => m.type === 'moveHint'));
  worker.say('bestmove e7e5');
  await new Promise((r) => setTimeout(r, 5));
  const hint = sent.at(-1);
  assert.deepEqual([hint.type, hint.san, hint.positionId], ['moveHint', 'e5', chess.position.positionId]);
  const ids = sent.map((m) => m.positionId);
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
});

const LIFT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPP1PPP/RNBQKBNR';
const NF3 = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R';

test('peças demais para uma partida não chegam ao Stockfish', () => {
  assert.match(illegalReason('rnbqkbnr/pppppppp/8/8/8/4N3/PPPPPPPP/RNBQKBNR w - - 0 1'), /demais/);
  assert.match(illegalReason('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKNNR w - - 0 1'), /demais/);
  assert.equal(illegalReason('4k3/8/8/8/8/8/PPPPPPP1/QQ2K3 w - - 0 1'), null); // um peão promovido
});

test('vez escolhida antes da primeira confirmação volta depois do lance em etapas', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  tracker.setTurn('w');
  feed(START);
  feed(LIFT);
  assert.equal(tracker.state().turn, null);
  feed(E4);
  assert.equal(tracker.state().turn, 'b');
});

test('corrigir uma peça não é um lance: a vez fica', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  const misread = { override: { g1: ['B', 0.95] } };
  feed(START, 12, misread);
  tracker.setTurn('w');
  tracker.setPiece('g1', 'N');
  assert.equal(tracker.state().turn, 'w');
  feed(LIFT, 12, misread);
  feed(E4, 12, misread);
  assert.equal(tracker.state().turn, 'b');
  tracker.clearPiece('g1');
  assert.equal(tracker.state().turn, 'b');
});

test('corrigir a casa de chegada de um lance mal lido completa o lance', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  tracker.setTurn('w');
  feed(E4, 12, { override: { e4: ['B', 0.9] } });
  assert.equal(tracker.state().turn, null);
  tracker.setPiece('e4', 'P');
  assert.equal(tracker.state().turn, 'b');
});

test('lance desfeito devolve a vez; repetir a posição jogando continua certo', () => {
  const tracker = new Tracker();
  const feed = feeder(tracker);
  feed(START);
  tracker.setTurn('w');
  feed(NF3);
  feed(START);
  assert.equal(tracker.state().turn, 'w');
  for (const [placement, turn] of [[NF3, 'b'],
    ['rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R', 'w'],
    ['rnbqkb1r/pppppppp/5n2/8/8/8/PPPPPPPP/RNBQKBNR', 'b'], [START, 'w']]) {
    feed(placement);
    assert.equal(tracker.state().turn, turn, placement);
  }
});

test('worker que quebra ou emudece é trocado no pedido seguinte', async () => {
  const workers = [];
  const engine = new Engine(() => { workers.push(fakeWorker()); return workers.at(-1); }, { graceMs: 30 });
  const fen = `${START} w - - 0 1`;
  const crashed = engine.analyze(fen, { movetime: 5000 });
  await new Promise((r) => setTimeout(r, 5));
  workers[0].onerror({ message: 'abortou' });
  await assert.rejects(crashed, /abortou/);
  await assert.rejects(engine.analyze(fen, { movetime: 1 }), /não respondeu/);
  const third = engine.analyze(fen, { movetime: 5000 });
  await new Promise((r) => setTimeout(r, 5));
  workers[2].say('bestmove e2e4');
  assert.equal((await third).san, 'e4');
  assert.equal(workers.length, 3);
});

// O Stockfish de verdade, o mesmo arquivo que vai para o óculos, como processo do Node.
function nodeStockfish() {
  const child = spawn(process.execPath, [fileURLToPath(ENGINE_URL)]);
  const worker = {
    postMessage: (line) => child.stdin.write(`${line}\n`),
    terminate: () => child.kill(),
  };
  createInterface({ input: child.stdout }).on('line', (data) => worker.onmessage?.({ data }));
  return worker;
}

test('com o Stockfish real: acha o mate e entrega MoveHint', { timeout: 30000 }, async () => {
  let got;
  const done = new Promise((resolve) => { got = resolve; });
  const onMessage = (m) => m.type === 'moveHint' && got(m);
  const chess = createChess({ mode: 'free', engine: new Engine(nodeStockfish), movetime: 500, onMessage });
  const feed = feeder({ push: (r) => chess.handle(r) });
  feed('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR');
  chess.handle({ type: 'command', t: 1, name: 'setTurn', turn: 'w' });
  const hint = await done;
  chess.destroy();
  assert.deepEqual([hint.from, hint.to, hint.san, hint.mate], ['h5', 'f7', 'Qxf7#', 1]);
});
