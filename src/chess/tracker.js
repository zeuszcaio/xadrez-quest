// Joins several BoardReading (one frame each) into a confirmed position,
// applies manual corrections and tracks turn, castling and en passant.
import { PIECES, isWhite, squareIndex, squareName, toFen } from './board.js';
import { findMove, illegalReason, validCastling, validEnPassant } from './rules.js';

const DEFAULTS = {
  window: 12,      // readings considered
  minReadings: 8,  // minimum to confirm anything
  agreement: 0.75, // fraction of the weight the winning piece needs to have
  minP: 0.5,       // minimum mean confidence of the winner
  maxGapMs: 3000,  // a pause longer than this (board out of view) discards old readings
};

export class Tracker {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.reset();
  }

  reset() {
    this.readings = [];
    this.lastT = 0;
    this.corrections = new Map(); // index -> { piece, seen: Set of the corrected readings }
    this.observed = null;         // last board read without doubts (without corrections)
    this.confirmed = null;        // last confirmed board (with corrections)
    this.turn = null;             // "w" | "b" | null (unknown)
    this.castling = '-';
    this.enPassant = null;
    this.history = [];            // confirmed positions with a known turn, the last is the base
  }

  get base() {
    return this.history.at(-1) ?? null;
  }

  /** @param {import('./types.js').BoardReading} reading */
  push(reading) {
    if (!isReading(reading)) return false;
    if (this.readings.length) {
      if (reading.t <= this.lastT) return false; // arrived out of order
      if (reading.t - this.lastT > this.options.maxGapMs) this.readings = [];
    }
    this.lastT = reading.t;
    this.readings.push(reading);
    if (this.readings.length > this.options.window) this.readings.shift();
    this.#observe();
    return true;
  }

  /** Manual correction of a square; `piece` null = empty square. */
  setPiece(square, piece) {
    const i = squareIndex(square);
    if (i < 0 || (piece !== null && !PIECES.includes(piece))) return;
    const { board, unsure } = this.#vote();
    const seen = unsure.has(i) || this.readings.length < this.options.minReadings
      ? new Set(this.readings.map((r) => r.squares[i].piece))
      : new Set([board[i]]);
    const old = this.corrections.has(i) ? new Set([this.corrections.get(i).piece]) : seen;
    this.corrections.set(i, { piece, seen });
    this.#rewrite(i, old, piece);
    this.enPassant = null;
  }

  clearPiece(square) {
    const i = squareIndex(square);
    const correction = this.corrections.get(i);
    if (!correction) return;
    this.corrections.delete(i);
    this.#rewrite(i, new Set([correction.piece]), this.#vote().board[i]);
    this.enPassant = null;
  }

  // Correcting a reading is not a move: the same error is removed from the stored positions.
  // If, once corrected, the board completes a move, the move was what had been misread.
  #rewrite(i, old, piece) {
    if (this.base && this.confirmed) {
      const board = [...this.confirmed];
      board[i] = piece;
      if (findMove(this.base, board)) return;
    }
    for (const entry of this.history) if (old.has(entry.board[i])) entry.board[i] = piece;
    if (this.confirmed && old.has(this.confirmed[i])) this.confirmed[i] = piece;
  }

  /** @param {"w"|"b"} turn */
  setTurn(turn) {
    if (turn !== 'w' && turn !== 'b') return;
    if (turn !== this.turn) this.enPassant = null;
    this.turn = turn;
    // Before the first confirmed position there is nothing to store; #follow stores it later.
    if (!this.confirmed) return;
    if (this.base && same(this.base.board, this.confirmed)) this.history.pop();
    this.#remember(this.confirmed);
  }

  setCastling(castling) {
    if (!/^(-|K?Q?k?q?)$/.test(castling) || !castling) return;
    this.castling = castling;
    if (this.base) this.base.castling = castling;
  }

  setEnPassant(square) {
    if (square !== null && !/^[a-h][36]$/.test(square)) return;
    this.enPassant = square;
    if (this.base) this.base.enPassant = square;
  }

  /** Current position. `reason` says, in Portuguese, why it cannot be analyzed. */
  state() {
    let { board, unsure } = this.#vote();
    for (const [i, c] of this.corrections) {
      board[i] = c.piece;
      unsure.delete(i);
    }
    let reason = null;
    let problem = null; // "uncertain" | "invalid"
    if (this.readings.length < this.options.minReadings) {
      // Seeing the board again: if every reading matches the last confirmed
      // position, it still holds; the first different one puts it in doubt.
      const differ = this.#differences(this.confirmed);
      if (this.confirmed && !differ.length) [board, unsure] = [[...this.confirmed], new Set()];
      else {
        unsure = new Set(differ);
        reason = this.readings.length ? 'Olhando o tabuleiro…' : 'Esperando o tabuleiro.';
      }
    } else if (unsure.size) {
      reason = `Em dúvida: ${[...unsure].map(squareName).join(', ')}.`;
    }
    if (reason) problem = 'uncertain';
    else {
      this.#follow(board);
      this.confirmed = [...board];
      reason = this.#illegal(board);
      if (reason) problem = 'invalid';
    }
    return {
      t: this.lastT,
      fen: this.#fen(board),
      turn: this.turn,
      status: problem === 'uncertain' ? 'uncertain' : 'confirmed',
      uncertain: [...unsure].map(squareName),
      corrected: [...this.corrections.keys()].map(squareName),
      board,
      problem,
      reason,
    };
  }

  #fen(board) {
    const turn = this.turn ?? 'w';
    return toFen(board, turn, validCastling(board, this.castling), validEnPassant(board, turn, this.enPassant));
  }

  #illegal(board) {
    if (this.turn) return illegalReason(this.#fen(board));
    // Without the turn, only a position that works for neither side is invalid.
    const white = illegalReason(toFen(board, 'w'));
    return white && illegalReason(toFen(board, 'b')) ? white : null;
  }

  #snapshot(board) {
    return { board: [...board], turn: this.turn, castling: this.castling, enPassant: this.enPassant };
  }

  #remember(board) {
    this.history.push(this.#snapshot(board));
    if (this.history.length > 200) this.history.shift();
  }

  // When the board changes, looks for what explains the change from the last position
  // with a known turn: the next move, the return to an earlier position (move
  // undone) or a move by the other side. Intermediate steps (piece in hand, captured piece
  // already removed) leave the turn unknown until the move is complete.
  #follow(board) {
    if (!this.confirmed) {
      if (this.turn && !this.base) this.#remember(board);
      return;
    }
    if (same(this.confirmed, board)) return;
    const previous = this.base ?? this.#snapshot(this.confirmed);
    let move = this.base && findMove(previous, board, [previous.turn]);
    if (!move) {
      const at = this.history.findLastIndex((entry) => same(entry.board, board));
      if (at >= 0) {
        this.history.length = at + 1;
        ({ turn: this.turn, castling: this.castling, enPassant: this.enPassant } = this.base);
        return;
      }
      move = findMove(previous, board);
    }
    if (!move) {
      this.turn = null;
      this.enPassant = null;
      return;
    }
    // The turn was unknown: the move also reveals that of the previous position.
    if (!this.base) this.history.push({ ...previous, turn: move.turn === 'w' ? 'b' : 'w' });
    this.turn = move.turn;
    this.castling = validCastling(board, previous.castling);
    this.enPassant = move.enPassant;
    this.#remember(board);
  }

  // Squares where some reading in the window disagrees with `board`.
  #differences(board) {
    if (!board) return [];
    const found = new Set();
    for (const { squares } of this.readings) {
      squares.forEach(({ piece, p }, i) => {
        if (!this.corrections.has(i) && (piece !== board[i] || p < this.options.minP)) found.add(i);
      });
    }
    return [...found];
  }

  #vote() {
    const board = Array(64).fill(null);
    const unsure = new Set();
    if (!this.readings.length) return { board, unsure };
    for (let i = 0; i < 64; i++) {
      const votes = new Map();
      let total = 0;
      for (const { squares } of this.readings) {
        const { piece, p } = squares[i];
        const v = votes.get(piece) ?? { weight: 0, n: 0 };
        v.weight += p;
        v.n += 1;
        votes.set(piece, v);
        total += p;
      }
      const [piece, v] = [...votes].sort((a, b) => b[1].weight - a[1].weight)[0];
      board[i] = piece;
      if (!(v.weight >= total * this.options.agreement && v.weight / v.n >= this.options.minP)) {
        unsure.add(i);
      }
    }
    return { board, unsure };
  }

  // Undoes corrections that became outdated because the pieces moved.
  #observe() {
    if (this.readings.length < this.options.minReadings) return;
    const { board, unsure } = this.#vote();
    for (const [i, c] of this.corrections) {
      if (!unsure.has(i) && !c.seen.has(board[i])) this.corrections.delete(i);
    }
    if (unsure.size) return;
    const before = this.observed;
    this.observed = board;
    if (!before) return;
    // A piece the model does not see (read as empty and corrected by hand) loses the correction
    // when it "appears" on another square without having left any the model could see.
    const changed = board.map((_, i) => i).filter((i) => board[i] !== before[i]);
    for (const i of changed) {
      const piece = board[i];
      if (!piece || changed.some((j) => before[j] === piece)) continue;
      if (before[i] && isWhite(before[i]) === isWhite(piece)) continue; // only changed class
      const ghosts = [...this.corrections].filter(([, c]) => c.piece === piece && c.seen.has(null));
      if (ghosts.length === 1) this.corrections.delete(ghosts[0][0]);
    }
  }
}

const same = (a, b) => a.every((piece, i) => piece === b[i]);

function isReading(r) {
  return Number.isFinite(r?.t) && Array.isArray(r.squares) && r.squares.length === 64 &&
    r.squares.every((s) => s && (s.piece === null || PIECES.includes(s.piece)) && s.p >= 0 && s.p <= 1);
}
