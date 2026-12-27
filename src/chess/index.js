// Entry point of the Chess module: takes BoardReading and UserCommand;
// outputs Position, MoveHint, ClearHint and the panel drawing.
import { Tracker } from './tracker.js';
import { GameTracker } from './game.js';
import { ENGINE_URL, Engine } from './engine.js';
import { destinations, gameOver } from './rules.js';
import { squareIndex } from './board.js';
import { PANEL_HEIGHT, PANEL_WIDTH, drawPanel, hitTest } from './panel.js';

export { PANEL_WIDTH, PANEL_HEIGHT, ENGINE_URL };

export const SAVE_KEY = 'xadrez-quest:partida';
export const SIDE_KEY = 'xadrez-quest:lado';

// Accessing localStorage may throw (cookies blocked); in Node it does not exist.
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
 * @param {HTMLCanvasElement|OffscreenCanvas} [options.canvas] where the panel is drawn
 * @param {() => void} [options.onDraw] the canvas changed (e.g. texture.needsUpdate = true)
 * @param {Engine} [options.engine]
 * @param {number} [options.movetime] calculation time per position, in ms
 * @param {"game"|"free"} [options.mode] game (colors and legal moves) or reading by piece type
 * @param {Storage|null} [options.storage] where the game is saved (default: localStorage; null = do not save)
 * @param {object} [options.tracker] confirmation tuning (see game.js and tracker.js)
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
  let mySide = side; // there is a hint only on this side's turn
  try {
    const saved = storage?.getItem(SIDE_KEY);
    if (saved === 'w' || saved === 'b') mySide = saved;
  } catch { /* storage blocked: the default applies */ }
  let key = '';
  let confirmNew = false; // "Nova partida" (new game) deletes the saved one: asks for a second tap
  let stored = '';

  // The saved game as it is now; `orientation` is the bottom side of the diagram.
  const snapshot = () => (mode === 'game'
    ? JSON.stringify({ ...state.save(), orientation: flipped ? 'black' : 'white' }) : '');

  function persist() {
    if (mode !== 'game') return;
    const data = snapshot();
    if (data === stored) return;
    stored = data;
    try {
      storage?.setItem(SAVE_KEY, data);
    } catch { /* storage full or blocked: the game goes on without saving */ }
  }

  // Resumes the saved game, if there is one this code understands.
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

  // Emits a new Position when something changed: clears the hint, stops the engine and only then recalculates.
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
    // Only the list of doubtful or corrected squares changed: the hint being calculated still holds.
    if (!changedPosition) {
      send(positionMessage());
      draw();
      return;
    }
    positionId++;
    if (positionId > 1) persist(); // the first one is the opening one: it does not overwrite what is saved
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

  // What the panel needs to know to draw and to find what was tapped.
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
        // The readings still hold: the board in front is the same.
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
        } catch { /* no storage: it holds until reload */ }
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
      default: return; // command of another module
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
    /** Accepts BoardReading and UserCommand; ignores the rest. */
    handle(message) {
      if (message?.type === 'command') run(message);
      else if (message?.type === 'boardCorners' && mode === 'game') state.hand(message.hand);
      else if (message?.type === 'boardReading' && state.push(message)) update();
    },
    /** Click or controller ray, in panel pixels. Returns true if it hit something. */
    select(x, y) {
      const hit = hitTest(x, y, view());
      if (!hit) return false;
      act(hit);
      draw();
      return true;
    },
    /** New game: forgets readings, corrections and turn. */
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
