// Junta várias BoardReading (um quadro cada) em uma posição confirmada,
// aplica as correções manuais e acompanha vez, roque e en passant.
import { PIECES, isWhite, squareIndex, squareName, toFen } from './board.js';
import { findMove, illegalReason, validCastling, validEnPassant } from './rules.js';

const DEFAULTS = {
  window: 12,      // leituras consideradas
  minReadings: 8,  // mínimo para confirmar qualquer coisa
  agreement: 0.75, // fração do peso que a peça vencedora precisa ter
  minP: 0.5,       // confiança média mínima da vencedora
  maxGapMs: 3000,  // pausa maior que isto (tabuleiro fora da vista) descarta as leituras antigas
};

export class Tracker {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.reset();
  }

  reset() {
    this.readings = [];
    this.lastT = 0;
    this.corrections = new Map(); // índice -> { piece, seen: Set das leituras corrigidas }
    this.observed = null;         // último tabuleiro lido sem dúvidas (sem correções)
    this.confirmed = null;        // último tabuleiro confirmado (com correções)
    this.turn = null;             // "w" | "b" | null (desconhecida)
    this.castling = '-';
    this.enPassant = null;
    this.base = null;             // último tabuleiro confirmado com a vez conhecida
  }

  /** @param {import('./types.js').BoardReading} reading */
  push(reading) {
    if (!isReading(reading)) return false;
    if (this.readings.length) {
      if (reading.t <= this.lastT) return false; // chegou fora de ordem
      if (reading.t - this.lastT > this.options.maxGapMs) this.readings = [];
    }
    this.lastT = reading.t;
    this.readings.push(reading);
    if (this.readings.length > this.options.window) this.readings.shift();
    this.#observe();
    return true;
  }

  /** Correção manual de uma casa; `piece` null = casa vazia. */
  setPiece(square, piece) {
    const i = squareIndex(square);
    if (i < 0 || (piece !== null && !PIECES.includes(piece))) return;
    const { board, unsure } = this.#vote();
    const seen = unsure.has(i) || this.readings.length < this.options.minReadings
      ? new Set(this.readings.map((r) => r.squares[i].piece))
      : new Set([board[i]]);
    this.corrections.set(i, { piece, seen });
    this.enPassant = null;
  }

  clearPiece(square) {
    this.corrections.delete(squareIndex(square));
    this.enPassant = null;
  }

  /** @param {"w"|"b"} turn */
  setTurn(turn) {
    if (turn !== 'w' && turn !== 'b') return;
    if (turn !== this.turn) this.enPassant = null;
    this.turn = turn;
    this.base = this.confirmed && this.#snapshot(this.confirmed);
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

  /** Posição atual. `reason` diz, em português, por que não dá para analisar. */
  state() {
    let { board, unsure } = this.#vote();
    for (const [i, c] of this.corrections) {
      board[i] = c.piece;
      unsure.delete(i);
    }
    let reason = null;
    let problem = null; // "uncertain" | "invalid"
    if (this.readings.length < this.options.minReadings) {
      // Voltando a ver o tabuleiro: se cada leitura confere com a última posição
      // confirmada, ela continua valendo; a primeira diferente a põe em dúvida.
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
    // Sem a vez, só é inválida a posição que não serve para nenhum dos dois lados.
    const white = illegalReason(toFen(board, 'w'));
    return white && illegalReason(toFen(board, 'b')) ? white : null;
  }

  #snapshot(board) {
    return { board: [...board], turn: this.turn, castling: this.castling, enPassant: this.enPassant };
  }

  // Quando o tabuleiro muda, procura o lance legal que explica a mudança a partir da
  // última posição com a vez conhecida. Isso cobre os passos intermediários (peça na
  // mão, capturada já retirada): a vez some neles e volta quando o lance se completa.
  #follow(board) {
    if (this.confirmed && same(this.confirmed, board)) return;
    if (this.base && same(this.base.board, board)) {
      ({ turn: this.turn, castling: this.castling, enPassant: this.enPassant } = this.base);
      return;
    }
    const previous = this.base ?? (this.confirmed && this.#snapshot(this.confirmed));
    if (!previous) return;
    const move = findMove(previous, board);
    if (!move) {
      this.turn = null;
      this.enPassant = null;
      return;
    }
    this.turn = move.turn;
    this.castling = validCastling(board, previous.castling);
    this.enPassant = move.enPassant;
    this.base = this.#snapshot(board);
  }

  // Casas em que alguma leitura da janela discorda de `board`.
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

  // Desfaz correções que ficaram velhas porque as peças se mexeram.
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
    // Uma peça que o modelo não vê (lida como vazia e corrigida à mão) perde a correção
    // quando "aparece" em outra casa sem ter saído de nenhuma que o modelo via.
    const changed = board.map((_, i) => i).filter((i) => board[i] !== before[i]);
    for (const i of changed) {
      const piece = board[i];
      if (!piece || changed.some((j) => before[j] === piece)) continue;
      if (before[i] && isWhite(before[i]) === isWhite(piece)) continue; // só trocou de classe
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
