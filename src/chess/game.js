// Game mode: starts from a known position and deduces each move by comparing only the read colors
// (empty, white, black) with the ones each legal move would leave. The piece type comes from the history.
import { Chess } from './vendor/chess.js/chess.js';
import { START_FEN, fromPlacement, isWhite, squareIndex, squareName, toPlacement } from './board.js';
import { illegalReason, validCastling } from './rules.js';

const DEFAULTS = {
  window: 12,       // readings considered
  minReadings: 8,   // minimum to conclude anything
  agreement: 0.75,  // fraction of the weight the winning color needs to have
  minP: 0.5,        // minimum mean confidence of the winner
  maxGapMs: 3000,   // a pause longer than this discards old readings
  maxUnsure: 4,     // more squares in doubt than this (hand on the board): conclude nothing
  lostMs: 2500,     // difference unchanged for this long: offer options to the user
  quickReadings: 3, // equal readings, out of the last 4, that are enough when a single move explains them...
  quickMs: 300,     // ...and that cover at least this much time
  seqMs: 900,       // board still for this long before looking for 2 or 3 moves
};

const SAVE_VERSION = 1;
const colorOf = (piece) => (piece ? (isWhite(piece) ? 'w' : 'b') : null);
const colorsOf = (fen) => fromPlacement(fen).map(colorOf);
const uciOf = (move) => move.from + move.to + (move.promotion ?? '');

export class GameTracker {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.start();
  }

  /** Starts a game. Returns the reason if the `fen` cannot be played. */
  start(fen = START_FEN) {
    const clean = sanitize(fen);
    if (!clean.fen) return clean.reason;
    this.stack = [{ fen: clean.fen, san: null, uci: null }];
    this.startFen = clean.fen;
    this.corrections = [];      // manual corrections, with the number of moves made up to then
    this.resumed = false;
    this.tolerated = new Map(); // square -> color the model insists on reading wrong
    this.excluded = new Set();  // undone moves: do not detect them again until the board goes back
    this.readings = [];
    this.lastT = 0;
    this.synced = false;        // has the board already been seen matching the game?
    this.recent = [];           // last readings, with the time of each
    this.run = null;            // the picture of them and since when it has been the same
    this.priority = null;
    this.seen = new Set();      // still boards seen since the last move
    this.#settled();
    return null;
  }

  get fen() { return this.stack.at(-1).fen; }
  get history() { return this.stack.slice(1).map((entry) => entry.san); }
  get turn() { return this.fen.split(' ')[1]; }

  /** What is stored to resume the game after reloading the page. */
  save() {
    return {
      version: SAVE_VERSION,
      startFen: this.startFen,
      moves: this.stack.slice(1).map((entry) => entry.uci),
      turn: this.turn,
      corrections: this.corrections,
    };
  }

  /** Rebuilds a saved game. Returns false, changing nothing, if the content is not usable. */
  restore(saved) {
    if (saved?.version !== SAVE_VERSION || !Array.isArray(saved.moves) || !Array.isArray(saved.corrections)) return false;
    const next = new GameTracker(this.options);
    try {
      if (next.start(saved.startFen)) return false;
      const correct = (ply) => {
        for (const c of saved.corrections.filter((entry) => entry.ply === ply)) {
          if ('square' in c) next.setPiece(c.square, c.piece);
          else if ('turn' in c) next.setTurn(c.turn);
          else if ('castling' in c) next.setCastling(c.castling);
          else if ('enPassant' in c) next.setEnPassant(c.enPassant);
          else if ('fen' in c && next.#replace(c.fen, { fen: c.fen })) throw new Error('posição salva inválida');
        }
      };
      for (const [ply, uci] of saved.moves.entries()) {
        correct(ply);
        const move = legalMove(next.fen, uci);
        if (!move) return false;
        next.#apply(move);
      }
      correct(saved.moves.length);
      next.setTurn(saved.turn);
    } catch {
      return false;
    }
    // The position holds from the start (the Model needs it to calibrate); the first reading checks it.
    next.synced = false;
    next.resumed = true;
    next.lastT = this.lastT;
    Object.assign(this, next);
    return true;
  }

  /** Where the hand passed ({state, squares}, from Vision). Only priority order: nothing is discarded. */
  hand(hand) {
    if (hand?.state === 'left') {
      this.priority = new Set((hand.squares ?? []).map(squareIndex).filter((i) => i >= 0));
    }
  }

  push(reading) {
    const squares = normalize(reading);
    if (!squares) return false;
    if (this.readings.length) {
      if (reading.t <= this.lastT) return false;
      if (reading.t - this.lastT > this.options.maxGapMs) {
        this.readings = [];
        this.recent = [];
        this.run = null;
        this.since = null;
      }
    }
    this.lastT = reading.t;
    this.readings.push(squares);
    this.recent.push({ squares, t: reading.t });
    this.#track();
    if (this.readings.length > this.options.window) this.readings.shift();
    this.#evaluate();
    return true;
  }

  /** Move given by the user (or swap of the piece promoted in the last move). */
  playMove(uci) {
    let at = this.stack.length;
    let move = legalMove(this.fen, uci);
    const last = this.stack.at(-1).uci;
    if (!move && last && uci.slice(0, 4) === last.slice(0, 4)) {
      at--;
      move = legalMove(this.stack[at - 1].fen, uci);
    }
    if (!move) return false;
    const seen = this.#vote();
    this.#cut(at);
    this.#apply(move);
    // If the pieces are already in place and a square of the move is misread, do not insist on it.
    const expected = colorsOf(this.fen);
    for (const i of changedSquares(move)) {
      if (this.readings.length && !seen.unsure.has(i) && !seen.covered.has(i) && seen.colors[i] !== expected[i]) {
        this.tolerated.set(i, seen.colors[i]);
      }
    }
    return true;
  }

  /** Applies option `index` of `choices` (a move, or a sequence of them). */
  chooseOption(index) {
    const ucis = this.choices[index]?.ucis;
    if (!ucis) return false;
    const before = this.stack.length;
    for (const uci of ucis) this.playMove(uci);
    return this.stack.length > before;
  }

  /**
   * Gives up reconstructing the moves and adopts what the camera sees. Each piece's type is that of the one that
   * disappeared of the same color; the previous score sheet stays. Returns the reason if it cannot.
   */
  continueFromBoard() {
    const { colors, unsure, covered } = this.#vote();
    if (this.readings.length < this.options.minReadings || unsure.size || covered.size) {
      return 'Deixe o tabuleiro inteiro à vista, sem a mão na frente.';
    }
    const [placement, turn, castling] = this.fen.split(' ');
    const before = fromPlacement(placement);
    const board = before.map((piece, i) => (colorOf(piece) === colors[i] ? piece : null));
    const gone = before.map((piece, i) => ({ piece, i })).filter(({ piece, i }) => piece && board[i] !== piece);
    const arrived = colors.map((color, i) => ({ color, i })).filter(({ color, i }) => color && !board[i]);
    // King first, so that it is never left out; then the nearest piece.
    gone.sort((a, b) => Number(b.piece.toLowerCase() === 'k') - Number(a.piece.toLowerCase() === 'k'));
    for (const { piece, i } of gone) {
      const near = arrived.filter((a) => a.color === colorOf(piece) && !board[a.i])
        .sort((a, b) => distance(a.i, i) - distance(b.i, i))[0];
      if (near) board[near.i] = piece;
    }
    for (const { color, i } of arrived) board[i] ??= color === 'w' ? 'P' : 'p';
    // Only one color changed: it is the other side's turn. Otherwise it stays, and the panel asks to check.
    const moved = new Set(arrived.map((a) => a.color));
    const next = moved.size === 1 ? (moved.has('w') ? 'b' : 'w') : turn;
    const fen = (side) => `${toPlacement(board)} ${side} ${validCastling(board, castling)} - 0 1`;
    const other = next === 'w' ? 'b' : 'w';
    const chosen = sanitize(fen(next)).fen ? fen(next) : fen(other);
    const reason = this.#replace(chosen, { fen: chosen });
    if (reason) return reason;
    this.tolerated.clear();
    this.excluded.clear();
    this.seen.clear();
    this.synced = true;
    return null;
  }

  undoMove() {
    if (this.stack.length < 2) return false;
    this.excluded.add(this.stack.at(-1).uci);
    this.#cut(this.stack.length - 1);
    this.tolerated.clear();
    this.synced = true;
    this.#settled();
    return true;
  }

  /** "It is right like this": the current differences are reading errors. */
  accept() {
    const { colors, unsure } = this.#vote();
    const expected = colorsOf(this.fen);
    for (let i = 0; i < 64; i++) {
      if (!unsure.has(i) && colors[i] !== expected[i]) this.tolerated.set(i, colors[i]);
    }
    this.excluded.clear();
    this.synced = true;
    this.#settled();
  }

  /** Corrects a piece of the known position. Refuses what would make the position impossible. */
  setPiece(square, piece) {
    const chess = new Chess(this.fen);
    const board = fromPlacement(this.fen);
    if (squareIndex(square) < 0) return false;
    board[squareIndex(square)] = piece;
    chess.remove(square);
    if (piece && !chess.put({ type: piece.toLowerCase(), color: colorOf(piece) }, square)) return false;
    const [, turn, castling] = this.fen.split(' ');
    const placement = chess.fen().split(' ')[0];
    const reason = this.#replace(`${placement} ${turn} ${validCastling(board, castling)} - 0 1`, { square, piece });
    if (!reason) this.tolerated.delete(squareIndex(square));
    return !reason;
  }

  setTurn(turn) {
    if ((turn !== 'w' && turn !== 'b') || turn === this.turn) return false;
    const [placement, , castling] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${castling} - 0 1`, { turn });
  }

  setCastling(castling) {
    if (!/^(-|K?Q?k?q?)$/.test(castling) || !castling) return false;
    const [placement, turn, , enPassant] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${validCastling(fromPlacement(placement), castling)} ${enPassant} 0 1`,
      { castling });
  }

  setEnPassant(square) {
    if (square !== null && !/^[a-h][36]$/.test(square)) return false;
    const [placement, turn, castling] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${castling} ${square ?? '-'} 0 1`, { enPassant: square });
  }

  state() {
    const board = fromPlacement(this.fen);
    let uncertain = this.differing;
    let reason = null;
    if (this.readings.length < this.options.minReadings) {
      // Out of view or coming back: the position holds until the first different reading.
      const expected = colorsOf(this.fen);
      const differ = new Set();
      for (const squares of this.readings) {
        squares.forEach(({ color, p }, i) => {
          if (p >= this.options.minP && color !== expected[i] && color !== this.tolerated.get(i)) differ.add(i);
        });
      }
      uncertain = [...differ];
      if (uncertain.length) reason = 'Olhando o tabuleiro…';
    } else if (this.problem) reason = this.problem;
    if (!reason && !this.synced && !this.resumed) reason = 'Mostre o tabuleiro para a câmera.';
    return {
      t: this.lastT,
      fen: this.fen,
      turn: this.turn,
      status: reason ? 'uncertain' : 'confirmed',
      uncertain: uncertain.map(squareName),
      corrected: [],
      options: reason ? this.choices.map((c) => c.san) : [],
      choices: reason ? this.choices : [],
      history: this.history,
      board,
      problem: reason ? 'uncertain' : null,
      lost: Boolean(reason) && this.lost,
      invalid: reason ? this.invalid : null,
      reason,
    };
  }

  // Replaces the current position (user correction).
  #replace(fen, correction) {
    const clean = sanitize(fen);
    if (!clean.fen) return clean.reason;
    this.corrections.push({ ply: this.stack.length - 1, ...correction });
    this.stack[this.stack.length - 1] = { ...this.stack.at(-1), fen: clean.fen, edited: true };
    this.#settled();
    return null;
  }

  // Keeps only the first `length` positions, and the corrections that still apply to them.
  #cut(length) {
    this.stack.length = length;
    this.seen.clear();
    this.corrections = this.corrections.filter((c) => c.ply < length);
  }

  #settled() {
    this.differing = [];
    this.problem = null;
    this.choices = [];
    this.lost = false;
    this.invalid = null;
    this.since = null;
  }

  #apply(move) {
    this.stack.push({ fen: move.after, san: move.san, uci: uciOf(move) });
    this.priority = null;
    for (const i of changedSquares(move)) this.tolerated.delete(i);
    this.excluded.clear();
    this.synced = true;
    this.seen.clear();
    this.#settled();
  }

  // A reading with weight 0 is a covered square: it does not count. With no other, the last confirmed value holds.
  #vote() {
    const colors = Array(64).fill(null);
    const unsure = new Set();
    const covered = new Set();
    if (!this.readings.length) return { colors, unsure, covered };
    const expected = colorsOf(this.fen);
    for (let i = 0; i < 64; i++) {
      const votes = new Map();
      let total = 0;
      for (const squares of this.readings) {
        const { color, p } = squares[i];
        if (p === 0) continue;
        const v = votes.get(color) ?? { weight: 0, n: 0 };
        v.weight += p;
        v.n += 1;
        votes.set(color, v);
        total += p;
      }
      // Covered now: what was seen before may no longer hold.
      if (!votes.size || this.readings.at(-1)[i].p === 0) {
        covered.add(i);
        colors[i] = this.tolerated.has(i) ? this.tolerated.get(i) : expected[i];
        continue;
      }
      const [color, v] = [...votes].sort((a, b) => b[1].weight - a[1].weight)[0];
      colors[i] = color;
      if (!(v.weight >= total * this.options.agreement && v.weight / v.n >= this.options.minP)) unsure.add(i);
    }
    return { colors, unsure, covered };
  }

  // Picture of the last readings (color seen in `quickReadings` of the `quickReadings + 1`; otherwise
  // undefined) and how long it has been the same.
  #track() {
    const { quickReadings: need, minP, window } = this.options;
    const recent = this.recent.slice(-(need + 1));
    const covered = new Set();
    const colors = Array.from({ length: 64 }, (_, i) => {
      if (this.recent.at(-1).squares[i].p === 0) {
        covered.add(i);
        return undefined;
      }
      for (const { squares } of recent) {
        const { color } = squares[i];
        if (recent.filter((r) => r.squares[i].color === color && r.squares[i].p >= minP).length >= need) return color;
      }
      return undefined;
    });
    const key = colors.map((c) => String(c)).join();
    if (this.run?.key === key) this.run.count++;
    else this.run = { key, colors, covered, count: 1, since: this.lastT };
    if (this.recent.length > window) this.recent.shift();
    // A whole board seen still counts as a witness of the intermediate positions.
    if (recent.length >= need && !colors.includes(undefined)) {
      this.seen.add(colors.join());
      if (this.seen.size > 40) this.seen.delete(this.seen.values().next().value);
    }
  }

  // How many squares of a move the reading contradicts.
  #compare(view, before, move) {
    const { colors, unsure, covered } = view;
    const from = colorsOf(before);
    const to = colorsOf(move.after);
    let wrong = 0;
    let missing = 0;
    let right = 0;
    let hidden = 0;
    for (let i = 0; i < 64; i++) {
      if (from[i] !== to[i]) {
        if (covered.has(i)) hidden++;
        else if (unsure.has(i)) missing++;
        else if (colors[i] === to[i]) right++;
        else wrong++;
      } else if (!unsure.has(i) && !covered.has(i) && colors[i] !== to[i] && colors[i] !== this.tolerated.get(i)) {
        return null;
      }
    }
    return { wrong, missing: missing + hidden, hidden, right };
  }

  // The only move the reading shows in full. A rival that only the covered squares
  // tell apart leaves the answer open.
  #single(view, before, skip) {
    const compared = legalMoves(before).filter((m) => !skip(uciOf(m)))
      .map((move) => ({ move, c: this.#compare(view, before, move) }));
    const exact = compared.filter(({ c }) => strict(c));
    const rival = compared.some(({ c }) => c && !c.wrong && c.right && c.hidden && c.hidden === c.missing);
    return { compared, exact, move: exact.length === 1 && !rival ? exact[0].move : null };
  }

  // Fast path: a few equal readings are enough when there is no doubt which move it was.
  // It is what catches the move before the opponent replies.
  #quick() {
    const { run, options, recent } = this;
    const need = options.quickReadings;
    if (!this.synced || this.excluded.size || recent.length < need
      || this.lastT - recent.at(-need).t < options.quickMs) return false;
    const expected = colorsOf(this.fen);
    if (!run.colors.some((c, i) => c !== undefined && c !== expected[i] && c !== this.tolerated.get(i))) return false;
    const unsure = new Set();
    const colors = run.colors.map((color, i) => {
      if (color !== undefined) return color;
      if (!run.covered.has(i)) unsure.add(i);
      return expected[i];
    });
    if (unsure.size + run.covered.size > options.maxUnsure) return false;
    const view = { colors, unsure, covered: run.covered };
    const { exact, move } = this.#single(view, this.fen, () => false);
    // From here on, only the readings that already show the move count (otherwise the old ones would undo it).
    const keep = () => { this.readings = recent.slice(-need).map((r) => r.squares); };
    if (move) {
      keep();
      this.#apply(move);
      return true;
    }
    const last = this.stack.at(-1);
    if (exact.length || this.stack.length < 2 || last.edited || (this.resumed && !this.synced)) return false;
    const fix = this.#single(view, this.stack.at(-2).fen, (uci) => uci === last.uci).move;
    if (!fix) return false;
    keep();
    this.#cut(this.stack.length - 1);
    this.#apply(fix);
    return true;
  }

  // After the hand leaves, two equal readings are enough for a move on the squares it passed over.
  // All 64 are still checked: what does not match follows the normal path.
  #guided() {
    const { priority, recent } = this;
    if (!priority?.size || !this.synced || this.excluded.size || recent.length < 2) return false;
    const [a, b] = recent.slice(-2);
    if (a.squares.some((s, i) => s.color !== b.squares[i].color || s.p < this.options.minP
      || b.squares[i].p < this.options.minP)) return false;
    const view = { colors: b.squares.map((s) => s.color), unsure: new Set(), covered: new Set() };
    const { move } = this.#single(view, this.fen, () => false);
    if (!move || !changedSquares(move).every((i) => priority.has(i))) return false;
    this.readings = [a.squares, b.squares];
    this.#apply(move);
    return true;
  }

  #evaluate() {
    if (this.#guided() || this.#quick()) return;
    if (this.readings.length < this.options.minReadings) return;
    const view = this.#vote();
    const { colors, unsure, covered } = view;
    // The first check needs to see the board, not just assume it.
    if (!this.synced && covered.size > this.options.maxUnsure) return;
    const expected = colorsOf(this.fen);
    const differing = [];
    for (let i = 0; i < 64; i++) {
      if (unsure.has(i)) continue;
      if (colors[i] === expected[i]) this.tolerated.delete(i);
      else if (colors[i] !== this.tolerated.get(i)) differing.push(i);
    }

    if (!differing.length && unsure.size <= this.options.maxUnsure) {
      this.excluded.clear();
      this.synced = true;
      this.#settled();
      return;
    }
    this.differing = differing.length ? differing : [...unsure];
    this.since ??= this.lastT;
    this.choices = [];
    this.lost = false;
    this.invalid = null;
    this.problem = this.excluded.size
      ? `Volte as peças: ${this.differing.map(squareName).join(', ')}.` : 'Lance em andamento…';
    if (unsure.size > this.options.maxUnsure) return;

    const { compared, exact, move } = this.#single(view, this.fen, (uci) => this.excluded.has(uci));
    if (move) return this.#apply(move);
    if (!exact.length && this.#amend(view)) return;
    if (this.excluded.size) return;

    const names = this.differing.map(squareName).join(', ');
    // No single move: maybe the opponent has already replied.
    const settled = this.run && !this.run.covered.size && !this.run.colors.includes(undefined)
      && this.lastT - this.run.since >= this.options.seqMs;
    let sequences = [];
    if (!exact.length && settled && !unsure.size && !covered.size) {
      sequences = this.#sequences(colors);
      // Three moves that only change two squares would be a piece going and coming back: before that,
      // a piece out of place is an invalid move.
      this.invalid = sequences.some((s) => s.ucis.length < 3) ? null : this.#impossible(colors, compared);
      if (this.invalid) {
        const { from, to, wrongTurn } = this.invalid;
        const why = wrongTurn ? `Não é a vez das ${this.turn === 'w' ? 'pretas' : 'brancas'}` : 'Lance inválido';
        this.problem = `${why}: volte a peça de ${to} para ${from}.`;
        return;
      }
      if (sequences.length === 1) return this.#follow(sequences[0]);
    }

    // Ambiguous or lost: after some time still, ask the user.
    if (!sequences.length && this.lastT - this.since < this.options.lostMs) return;
    let near = exact;
    if (!near.length) near = compared.filter(({ c }) => c && c.right && !c.wrong); // only doubt
    if (!near.length) near = compared.filter(({ c }) => c && c.right && c.wrong + c.missing <= 1);
    const singles = near.map(({ move: m }) => ({ san: m.san, ucis: [uciOf(m)] }));
    if (exact.length || (singles.length && !sequences.length)) {
      this.choices = singles;
      this.problem = `Qual foi o lance? Casas diferentes: ${names}.`;
      return;
    }
    this.lost = true;
    this.choices = sequences.length ? sequences : singles;
    this.problem = `Perdi a sequência. Casas diferentes: ${names}.`;
  }

  // A piece left a square and appeared on another, and no move explains it: invalid move, not a
  // lost sequence. A half-made legal move (king before the rook when castling, en passant pawn
  // still on the board) does not count.
  #impossible(colors, compared) {
    if (this.differing.length !== 2) return null;
    const expected = colorsOf(this.fen);
    const from = this.differing.find((i) => colors[i] === null && expected[i]);
    const to = this.differing.find((i) => colors[i] && colors[i] === expected[from]);
    if (from === undefined || to === undefined) return null;
    const halfway = compared.some(({ move }) => {
      const after = colorsOf(move.after);
      const changed = changedSquares(move);
      return this.differing.every((i) => changed.includes(i) && after[i] === colors[i]);
    });
    if (halfway) return null;
    return { from: squareName(from), to: squareName(to), wrongTurn: expected[from] !== this.turn };
  }

  // The last move may still be being adjusted: rook before the king when castling,
  // piece dragged to another square, or move undone on the board.
  #amend(view) {
    const last = this.stack.at(-1);
    // After resuming, the board first needs to match; a difference alone does not undo a move.
    if (this.stack.length < 2 || last.edited || this.excluded.size || (this.resumed && !this.synced)) return false;
    const before = this.stack.at(-2).fen;
    const fix = this.#single(view, before, (uci) => uci === last.uci);
    // In doubt (more than one, or a hidden rival) do not swap.
    if (fix.exact.length && !fix.move) return false;
    const found = fix.move ? [fix.move] : [];
    const undone = colorsOf(before);
    const current = colorsOf(this.fen);
    const { colors, unsure } = view;
    // Going back requires seeing the squares of the last move; the others may be in doubt.
    const back = undone.every((color, i) => (unsure.has(i)
      ? color === current[i]
      : colors[i] === color || colors[i] === this.tolerated.get(i)));
    if (found.length + back !== 1) return false;
    this.#cut(this.stack.length - 1);
    if (found.length) this.#apply(found[0]);
    else this.#settled();
    return true;
  }

  // Sequences of 2 (or, if none, 3) moves that leave the board as read; also redoing
  // the last move, if it was recorded before the piece reached its destination.
  #sequences(colors) {
    const key = `${this.fen} ${colors.join()} ${[...this.tolerated]}`;
    if (this.found?.key !== key) {
      const last = this.stack.at(-1);
      const back = this.stack.length > 1 && !last.edited && !this.resumed ? this.stack.at(-2).fen : null;
      // With the same number of moves, continuing and redoing the last one count the same.
      const tries = (depth) => [[this.fen, false], [back, true]].flatMap(([fen, redo]) => (fen
        ? search(fen, colors, this.tolerated, depth)
          .filter((f) => !redo || f.ucis[0] !== last.uci)
          .map((f) => ({ ...f, redo }))
        : []));
      let found = tries(2);
      if (!found.length) found = tries(3);
      this.found = { key, found };
    }
    // The intermediate positions, if they were seen still, break the tie.
    const all = this.found.found;
    const witnessed = all.filter((f) => f.between.every((b) => this.seen.has(b)));
    return witnessed.length === 1 ? witnessed : all;
  }

  #follow(sequence) {
    if (sequence.redo) this.#cut(this.stack.length - 1);
    for (const uci of sequence.ucis) this.#apply(legalMove(this.fen, uci));
  }
}

const strict = (c) => c && !c.wrong && !c.missing;
const distance = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs((a & 7) - (b & 7)));

// Fixed-depth search, with chess.js's internal generators (the public API computes the
// notation and FEN of each move, too slow for 3 moves). A move changes at most 4 squares.
function search(fen, colors, tolerated, depth, limit = 10) {
  const chess = new Chess(fen);
  const squares = Array.from({ length: 64 }, (_, i) => ((i >> 3) << 4) | (i & 7));
  const color = (i) => chess._board[squares[i]]?.color ?? null;
  const wrong = () => {
    let n = 0;
    for (let i = 0; i < 64; i++) if (color(i) !== colors[i] && tolerated.get(i) !== colors[i]) n++;
    return n;
  };
  const found = [];
  const path = [];
  const between = [];
  const walk = (left) => {
    for (const move of chess._moves({ legal: true })) {
      if (found.length > limit) return;
      if (move.promotion && move.promotion !== 'q') continue;
      chess._makeMove(move);
      path.push(move);
      const n = wrong();
      if (left === 1) {
        if (!n) found.push({ path: path.slice(), between: between.slice() });
      } else if (n <= 4 * (left - 1)) {
        between.push(Array.from({ length: 64 }, (_, i) => color(i)).join());
        walk(left - 1);
        between.pop();
      }
      path.pop();
      chess._undoMove();
    }
  };
  walk(depth);
  const name = (sq) => squareName((sq >> 4) * 8 + (sq & 7));
  return found.map((f) => {
    const replay = new Chess(fen);
    const ucis = f.path.map((m) => name(m.from) + name(m.to) + (m.promotion ?? ''));
    const san = ucis.map((uci) => replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
    return { san: san.join(' '), ucis, between: f.between };
  });
}

// Legal moves, with a single entry per promotion (the image does not tell the piece: assume queen).
function legalMoves(fen) {
  return new Chess(fen).moves({ verbose: true }).filter((m) => !m.promotion || m.promotion === 'q');
}

function legalMove(fen, uci) {
  return new Chess(fen).moves({ verbose: true }).find((m) => uciOf(m) === uci) ?? null;
}

function changedSquares(move) {
  const from = colorsOf(move.before);
  return colorsOf(move.after).map((color, i) => (color === from[i] ? -1 : i)).filter((i) => i >= 0);
}

function sanitize(fen) {
  const [placement, turn = 'w', castling = 'KQkq', enPassant = '-'] = String(fen).trim().split(/\s+/);
  const board = fromPlacement(placement);
  if (board.length !== 64 || (turn !== 'w' && turn !== 'b')) return { reason: 'Posição inválida.' };
  const full = `${placement} ${turn} ${validCastling(board, castling)} ${enPassant} 0 1`;
  const reason = illegalReason(full);
  return reason ? { reason } : { fen: full };
}

// Accepts {color, pColor} (game mode) or, failing that, {piece, p}.
function normalize(reading) {
  if (!Number.isFinite(reading?.t) || reading.squares?.length !== 64) return null;
  const squares = reading.squares.map((s) => (s?.color !== undefined
    ? { color: s.color, p: s.pColor }
    : { color: colorOf(s?.piece), p: s?.p }));
  return squares.every((s) => [null, 'w', 'b'].includes(s.color) && s.p >= 0 && s.p <= 1) ? squares : null;
}
