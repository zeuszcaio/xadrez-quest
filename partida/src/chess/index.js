// Ponto de entrada do módulo Xadrez: entram BoardReading e UserCommand;
// saem Position, MoveHint, ClearHint e o desenho do painel.
import { Tracker } from './tracker.js';
import { GameTracker } from './game.js';
import { ENGINE_URL, Engine } from './engine.js';
import { destinations, gameOver } from './rules.js';
import { squareIndex } from './board.js';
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
 * @param {"game"|"free"} [options.mode] partida (cores e lances legais) ou leitura por tipo de peça
 * @param {object} [options.tracker] ajustes da confirmação (ver game.js e tracker.js)
 */
export function createChess({ onMessage, canvas, onDraw, engine, movetime = 800, mode = 'game', tracker } = {}) {
  engine ??= new Engine();
  let state = mode === 'free' ? new Tracker(tracker) : new GameTracker(tracker);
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
    const nextKey = [next.fen, next.turn, next.problem, next.uncertain, next.corrected, next.history, next.options].join('|');
    if (nextKey === key) {
      if (next.reason !== position.reason) { position.reason = next.reason; draw(); }
      return;
    }
    const changedPosition = !position || position.fen !== next.fen || position.status !== next.status ||
      position.turn !== next.turn || position.problem !== next.problem ||
      String(position.history) !== String(next.history);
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
    const { t, fen, turn, status, uncertain, corrected, history = [], options = [] } = position;
    return { type: 'position', positionId, t, fen, turn, status, mode, history, options, uncertain, corrected };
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

  // O que o painel precisa saber para desenhar e para achar o que foi tocado.
  function view() {
    const playing = mode === 'game';
    const targets = playing && selected ? destinations(position.fen, selected) : [];
    const last = playing ? state.stack.at(-1).uci : null;
    return {
      mode, position, hint, selected, targets, flipped,
      message: position.reason ?? note,
      canUndo: playing && state.stack.length > 1,
      promotion: last?.length === 5 ? last : null,
    };
  }

  function draw() {
    if (!ctx) return;
    drawPanel(ctx, view());
    onDraw?.();
  }

  /** @param {import('./types.js').UserCommand & Record<string, any>} command */
  function run(command) {
    const game = mode === 'game';
    switch (command.name) {
      case 'startGame': {
        const next = new GameTracker(tracker);
        const reason = command.fen ? next.start(command.fen) : null;
        if (reason) { note = reason; draw(); return; }
        // As leituras continuam valendo: o tabuleiro à frente é o mesmo.
        next.lastT = state.lastT;
        state = next;
        mode = 'game';
        selected = null;
        key = '';
        position = null;
        break;
      }
      case 'playMove': if (!game || !state.playMove(command.uci)) return; break;
      case 'undoMove': if (!game || !state.undoMove()) return; break;
      case 'setTurn': state.setTurn(command.turn); break;
      case 'setPiece':
        if (state.setPiece(command.square, command.piece) === false) {
          note = 'Com essa correção a posição ficaria impossível.';
          draw();
          return;
        }
        break;
      case 'clearPiece': if (game) return; state.clearPiece(command.square); break;
      case 'setCastling': state.setCastling(command.castling); break;
      case 'setEnPassant': state.setEnPassant(command.square); break;
      default: return; // comando de outro módulo
    }
    update();
  }

  const command = (name, data) => run({ type: 'command', name, ...data });

  function act(hit) {
    if (hit.type === 'square') {
      if (selected && mode === 'game' && destinations(position.fen, selected).includes(hit.square)) {
        const from = selected;
        selected = null;
        const piece = position.board[squareIndex(from)];
        const promotes = piece?.toLowerCase() === 'p' && (hit.square[1] === '8' || hit.square[1] === '1');
        command('playMove', { uci: from + hit.square + (promotes ? 'q' : '') });
      } else selected = selected === hit.square ? null : hit.square;
    } else if (hit.type === 'flip') flipped = !flipped;
    else if (hit.type === 'turn') command('setTurn', { turn: hit.turn });
    else if (hit.type === 'clear') {
      for (const square of position.corrected) command('clearPiece', { square });
    } else if (hit.type === 'new') command('startGame');
    else if (hit.type === 'undo') command('undoMove');
    else if (hit.type === 'accept') { state.accept(); update(); }
    else if (hit.type === 'choice') {
      for (const uci of position.choices[hit.index]?.ucis ?? []) command('playMove', { uci });
    } else if (hit.type === 'promotion') command('playMove', { uci: hit.uci });
    else {
      const square = selected;
      selected = null;
      if (hit.type === 'unset') command('clearPiece', { square });
      else command('setPiece', { square, piece: hit.piece });
    }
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
      const hit = hitTest(x, y, view());
      if (!hit) return false;
      act(hit);
      draw();
      return true;
    },
    /** Nova partida: esquece leituras, correções e vez. */
    reset() {
      if (mode === 'game') command('startGame');
      else {
        state.reset();
        selected = null;
        update();
      }
    },
    get position() { return positionMessage(); },
    get hint() { return hint; },
    destroy() { engine.destroy(); },
  };
}
