// Ponto de entrada do módulo Xadrez: entram BoardReading e UserCommand;
// saem Position, MoveHint, ClearHint e o desenho do painel.
import { Tracker } from './tracker.js';
import { GameTracker } from './game.js';
import { ENGINE_URL, Engine } from './engine.js';
import { destinations, gameOver } from './rules.js';
import { squareIndex } from './board.js';
import { PANEL_HEIGHT, PANEL_WIDTH, drawPanel, hitTest } from './panel.js';

export { PANEL_WIDTH, PANEL_HEIGHT, ENGINE_URL };

export const SAVE_KEY = 'xadrez-quest:partida';
export const SIDE_KEY = 'xadrez-quest:lado';

// O acesso ao localStorage pode lançar erro (cookies bloqueados); no Node ele não existe.
function defaultStorage() {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {object} [options]
 * @param {(message: import('./types.js').Position|import('./types.js').MoveHint|
 *          import('./types.js').ClearHint) => void} [options.onMessage]
 * @param {HTMLCanvasElement|OffscreenCanvas} [options.canvas] onde o painel é desenhado
 * @param {() => void} [options.onDraw] o canvas mudou (ex.: texture.needsUpdate = true)
 * @param {Engine} [options.engine]
 * @param {number} [options.movetime] tempo de cálculo por posição, em ms
 * @param {"game"|"free"} [options.mode] partida (cores e lances legais) ou leitura por tipo de peça
 * @param {Storage|null} [options.storage] onde a partida é salva (padrão: localStorage; null = não salvar)
 * @param {object} [options.tracker] ajustes da confirmação (ver game.js e tracker.js)
 */
export function createChess({ onMessage, canvas, onDraw, engine, movetime = 1500, mode = 'game', side = 'w', tracker, storage = defaultStorage() } = {}) {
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
  let mySide = side; // só na vez deste lado há dica
  try {
    const saved = storage?.getItem(SIDE_KEY);
    if (saved === 'w' || saved === 'b') mySide = saved;
  } catch { /* armazenamento bloqueado: vale o padrão */ }
  let key = '';
  let confirmNew = false; // "Nova partida" apaga a salva: pede um segundo toque
  let stored = '';

  // A partida salva como está agora; `orientation` é o lado de baixo do diagrama.
  const snapshot = () => (mode === 'game'
    ? JSON.stringify({ ...state.save(), orientation: flipped ? 'black' : 'white' }) : '');

  function persist() {
    if (mode !== 'game') return;
    const data = snapshot();
    if (data === stored) return;
    stored = data;
    try {
      storage?.setItem(SAVE_KEY, data);
    } catch { /* armazenamento cheio ou bloqueado: a partida segue sem salvar */ }
  }

  // Retoma a partida salva, se houver uma que este código entenda.
  function load() {
    if (mode !== 'game') return false;
    let saved;
    try {
      saved = JSON.parse(storage?.getItem(SAVE_KEY) ?? 'null');
    } catch {
      return false;
    }
    if (!saved || !state.restore(saved)) return false;
    flipped = saved.orientation === 'black';
    selected = null;
    return true;
  }

  // Emite uma Position nova quando algo mudou: apaga a dica, para o motor e só então recalcula.
  function update() {
    const next = state.state();
    const nextKey = [next.fen, next.turn, next.problem, next.uncertain, next.corrected, next.history, next.options, next.lost, next.invalid?.from, next.invalid?.to].join('|');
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
    if (positionId > 1) persist(); // a primeira é a de abertura: não sobrescreve o que há salvo
    engine.cancel();
    hint = null;
    const over = !next.problem && next.turn ? gameOver(next.fen) : null;
    const waiting = mode === 'game' && !next.problem && next.turn !== mySide;
    send({ type: 'clearHint', positionId,
      reason: over ? 'gameOver' : next.problem ?? (!next.turn ? 'noTurn' : waiting ? 'opponent' : 'changed') });
    send(positionMessage());
    note = '';
    if (over) note = over === 'mate' ? 'Xeque-mate.' : 'Empate por afogamento.';
    else if (waiting) note = 'Vez do adversário.';
    else if (!next.problem) {
      if (next.turn) analyze(positionId, next.fen);
      else note = 'Diga de quem é a vez.';
    }
    draw();
  }

  function positionMessage() {
    const { t, fen, turn, status, uncertain, corrected, history = [], options = [], choices = [], lost = false, invalid = null } = position;
    return { type: 'position', positionId, t, fen, turn, status, mode, mySide, history, options, choices, lost, invalid, uncertain, corrected };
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
      mode, position, hint, selected, targets, flipped, confirmNew, mySide,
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
        update();
        persist();
        return;
      }
      case 'resumeGame':
        if (!load()) return;
        key = '';
        position = null;
        break;
      case 'playMove': if (!game || !state.playMove(command.uci)) return; break;
      case 'undoMove': if (!game || !state.undoMove()) return; break;
      case 'chooseOption': if (!game || !state.chooseOption(command.index)) return; break;
      case 'continueFromBoard': {
        if (!game) return;
        const reason = state.continueFromBoard();
        if (reason) { note = reason; draw(); return; }
        break;
      }
      case 'setSide':
        if (!game || (command.side !== 'w' && command.side !== 'b') || command.side === mySide) return;
        mySide = command.side;
        try {
          storage?.setItem(SIDE_KEY, mySide);
        } catch { /* sem armazenamento: vale até recarregar */ }
        key = '';
        position = null;
        break;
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
    const asked = confirmNew;
    confirmNew = false;
    if (hit.type === 'square') {
      if (selected && mode === 'game' && destinations(position.fen, selected).includes(hit.square)) {
        const from = selected;
        selected = null;
        const piece = position.board[squareIndex(from)];
        const promotes = piece?.toLowerCase() === 'p' && (hit.square[1] === '8' || hit.square[1] === '1');
        command('playMove', { uci: from + hit.square + (promotes ? 'q' : '') });
      } else selected = selected === hit.square ? null : hit.square;
    } else if (hit.type === 'flip') {
      flipped = !flipped;
      persist();
    }
    else if (hit.type === 'side') command('setSide', { side: hit.side });
    else if (hit.type === 'turn') command('setTurn', { turn: hit.turn });
    else if (hit.type === 'clear') {
      for (const square of position.corrected) command('clearPiece', { square });
    } else if (hit.type === 'new') {
      if (asked || !position.history.length) command('startGame');
      else confirmNew = true;
    }
    else if (hit.type === 'undo') command('undoMove');
    else if (hit.type === 'accept') { state.accept(); update(); }
    else if (hit.type === 'choice') command('chooseOption', { index: hit.index });
    else if (hit.type === 'continue') command('continueFromBoard');
    else if (hit.type === 'promotion') command('playMove', { uci: hit.uci });
    else {
      const square = selected;
      selected = null;
      if (hit.type === 'unset') command('clearPiece', { square });
      else command('setPiece', { square, piece: hit.piece });
    }
  }

  stored = snapshot();
  load();
  update();

  return {
    /** Aceita BoardReading e UserCommand; ignora o resto. */
    handle(message) {
      if (message?.type === 'command') run(message);
      else if (message?.type === 'boardCorners' && mode === 'game') state.hand(message.hand);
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
