// Ponto de entrada do módulo Xadrez: entram BoardReading e UserCommand;
// saem Position, MoveHint, ClearHint e o desenho do painel.
import { Tracker } from './tracker.js';
import { ENGINE_URL, Engine } from './engine.js';
import { gameOver } from './rules.js';
import { PANEL_HEIGHT, PANEL_WIDTH, drawPanel, hitTest } from './panel.js';

export { PANEL_WIDTH, PANEL_HEIGHT, ENGINE_URL };

/**
 * @param {object} [options]
 * @param {(message: import('./types.js').Position|import('./types.js').MoveHint|
 *          import('./types.js').ClearHint) => void} [options.onMessage]
 * @param {HTMLCanvasElement|OffscreenCanvas} [options.canvas] onde o painel é desenhado
 * @param {() => void} [options.onDraw] o canvas mudou (ex.: texture.needsUpdate = true)
 * @param {Engine} [options.engine]
 * @param {number} [options.movetime] tempo de cálculo por posição, em ms
 * @param {object} [options.tracker] ajustes da confirmação (ver tracker.js)
 */
export function createChess({ onMessage, canvas, onDraw, engine, movetime = 800, tracker } = {}) {
  engine ??= new Engine();
  const state = new Tracker(tracker);
  if (canvas) Object.assign(canvas, { width: PANEL_WIDTH, height: PANEL_HEIGHT });
  const ctx = canvas?.getContext('2d');

  let positionId = 0;
  let position = null;
  let hint = null;
  let note = '';
  let selected = null;
  let flipped = false;
  let key = '';

  // Emite uma Position nova quando algo mudou: apaga a dica, para o motor e só então recalcula.
  function update() {
    const next = state.state();
    const nextKey = [next.fen, next.turn, next.problem, next.uncertain, next.corrected].join('|');
    if (nextKey === key) {
      if (next.reason !== position.reason) { position.reason = next.reason; draw(); }
      return;
    }
    const changedPosition = !position || position.fen !== next.fen || position.status !== next.status ||
      position.turn !== next.turn || position.problem !== next.problem;
    key = nextKey;
    position = next;
    // Só mudou a lista de casas em dúvida ou corrigidas: a dica em cálculo continua valendo.
    if (!changedPosition) {
      send(positionMessage());
      draw();
      return;
    }
    positionId++;
    engine.cancel();
    hint = null;
    const over = !next.problem && next.turn ? gameOver(next.fen) : null;
    send({ type: 'clearHint', positionId, reason: over ? 'gameOver' : next.problem ?? (next.turn ? 'changed' : 'noTurn') });
    send(positionMessage());
    note = '';
    if (over) note = over === 'mate' ? 'Xeque-mate.' : 'Empate por afogamento.';
    else if (!next.problem) {
      if (next.turn) analyze(positionId, next.fen);
      else note = 'Diga de quem é a vez.';
    }
    draw();
  }

  function positionMessage() {
    const { t, fen, turn, status, uncertain, corrected } = position;
    return { type: 'position', positionId, t, fen, turn, status, uncertain, corrected };
  }

  function send(message) {
    onMessage?.(message);
  }

  function analyze(id, fen) {
    note = 'Pensando…';
    engine.analyze(fen, { movetime }).then((result) => {
      if (id !== positionId) return;
      note = result ? '' : 'O motor não devolveu um lance.';
      if (result) {
        hint = { type: 'moveHint', positionId: id, ...result };
        send(hint);
      }
      draw();
    }, (error) => {
      if (id !== positionId) return;
      note = error.message;
      draw();
    });
  }

  function draw() {
    if (!ctx) return;
    drawPanel(ctx, { position, hint, message: position.reason ?? note, selected, flipped });
    onDraw?.();
  }

  /** @param {import('./types.js').UserCommand & Record<string, any>} command */
  function run(command) {
    switch (command.name) {
      case 'setTurn': state.setTurn(command.turn); break;
      case 'setPiece': state.setPiece(command.square, command.piece); break;
      case 'clearPiece': state.clearPiece(command.square); break;
      case 'setCastling': state.setCastling(command.castling); break;
      case 'setEnPassant': state.setEnPassant(command.square); break;
      default: return; // comando de outro módulo
    }
    update();
  }

  update();

  return {
    /** Aceita BoardReading e UserCommand; ignora o resto. */
    handle(message) {
      if (message?.type === 'command') run(message);
      else if (message?.type === 'boardReading' && state.push(message)) update();
    },
    /** Clique ou raio do controle, em pixels do painel. Devolve true se acertou algo. */
    select(x, y) {
      const hit = hitTest(x, y, { selected, flipped });
      if (!hit) return false;
      if (hit.type === 'square') selected = selected === hit.square ? null : hit.square;
      else if (hit.type === 'flip') flipped = !flipped;
      else if (hit.type === 'turn') run({ type: 'command', name: 'setTurn', turn: hit.turn });
      else if (hit.type === 'clear') {
        for (const square of position.corrected) run({ type: 'command', name: 'clearPiece', square });
      } else {
        const square = selected;
        selected = null;
        run(hit.type === 'unset'
          ? { type: 'command', name: 'clearPiece', square }
          : { type: 'command', name: 'setPiece', square, piece: hit.piece });
      }
      draw();
      return true;
    },
    /** Nova partida: esquece leituras, correções e vez. */
    reset() {
      state.reset();
      selected = null;
      update();
    },
    get position() { return positionMessage(); },
    get hint() { return hint; },
    destroy() { engine.destroy(); },
  };
}
