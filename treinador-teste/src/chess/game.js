// Modo partida: parte de uma posição conhecida e deduz cada lance comparando só as cores lidas
// (vazia, branca, preta) com as que cada lance legal deixaria. O tipo da peça vem do histórico.
import { Chess } from './vendor/chess.js/chess.js';
import { START_FEN, fromPlacement, isWhite, squareIndex, squareName } from './board.js';
import { illegalReason, validCastling } from './rules.js';

const DEFAULTS = {
  window: 12,       // leituras consideradas
  minReadings: 8,   // mínimo para concluir qualquer coisa
  agreement: 0.75,  // fração do peso que a cor vencedora precisa ter
  minP: 0.5,        // confiança média mínima da vencedora
  maxGapMs: 3000,   // pausa maior que isto descarta as leituras antigas
  maxUnsure: 4,     // mais casas em dúvida que isto (mão no tabuleiro): não conclui nada
  lostMs: 2500,     // diferença parada por este tempo: oferece opções ao usuário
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

  /** Inicia uma partida. Devolve o motivo, se o `fen` não puder ser jogado. */
  start(fen = START_FEN) {
    const clean = sanitize(fen);
    if (!clean.fen) return clean.reason;
    this.stack = [{ fen: clean.fen, san: null, uci: null }];
    this.startFen = clean.fen;
    this.corrections = [];      // correções à mão, com o número de lances feitos até ali
    this.resumed = false;
    this.tolerated = new Map(); // casa -> cor que o modelo insiste em ler errado
    this.excluded = new Set();  // lances desfeitos: não redetectar até o tabuleiro voltar
    this.readings = [];
    this.lastT = 0;
    this.synced = false;        // o tabuleiro já foi visto conferindo com a partida?
    this.#settled();
    return null;
  }

  get fen() { return this.stack.at(-1).fen; }
  get history() { return this.stack.slice(1).map((entry) => entry.san); }
  get turn() { return this.fen.split(' ')[1]; }

  /** O que se guarda para retomar a partida depois de recarregar a página. */
  save() {
    return {
      version: SAVE_VERSION,
      startFen: this.startFen,
      moves: this.stack.slice(1).map((entry) => entry.uci),
      turn: this.turn,
      corrections: this.corrections,
    };
  }

  /** Refaz uma partida salva. Devolve false, sem mudar nada, se o conteúdo não servir. */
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
    // A posição vale de saída (o Modelo precisa dela para calibrar); a primeira leitura confere.
    next.synced = false;
    next.resumed = true;
    next.lastT = this.lastT;
    Object.assign(this, next);
    return true;
  }

  push(reading) {
    const squares = normalize(reading);
    if (!squares) return false;
    if (this.readings.length) {
      if (reading.t <= this.lastT) return false;
      if (reading.t - this.lastT > this.options.maxGapMs) {
        this.readings = [];
        this.since = null;
      }
    }
    this.lastT = reading.t;
    this.readings.push(squares);
    if (this.readings.length > this.options.window) this.readings.shift();
    this.#evaluate();
    return true;
  }

  /** Lance informado pelo usuário (ou troca da peça promovida no último lance). */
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
    // Se as peças já estão no lugar e uma casa do lance é mal lida, não insistir nela.
    const expected = colorsOf(this.fen);
    for (const i of changedSquares(move)) {
      if (this.readings.length && !seen.unsure.has(i) && !seen.covered.has(i) && seen.colors[i] !== expected[i]) {
        this.tolerated.set(i, seen.colors[i]);
      }
    }
    return true;
  }

  /** Aceita a proposta de dois lances. */
  playProposal() {
    for (const uci of this.proposal ?? []) this.playMove(uci);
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

  /** "Está certo assim": as diferenças atuais são erro de leitura. */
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

  /** Corrige uma peça da posição conhecida. Recusa o que deixaria a posição impossível. */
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
      // Fora da vista ou voltando: a posição vale até a primeira leitura diferente.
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
      reason,
    };
  }

  // Troca a posição atual (correção do usuário).
  #replace(fen, correction) {
    const clean = sanitize(fen);
    if (!clean.fen) return clean.reason;
    this.corrections.push({ ply: this.stack.length - 1, ...correction });
    this.stack[this.stack.length - 1] = { ...this.stack.at(-1), fen: clean.fen, edited: true };
    this.#settled();
    return null;
  }

  // Deixa só as `length` primeiras posições, e as correções que ainda valem nelas.
  #cut(length) {
    this.stack.length = length;
    this.corrections = this.corrections.filter((c) => c.ply < length);
  }

  #settled() {
    this.differing = [];
    this.problem = null;
    this.choices = [];
    this.proposal = null;
    this.since = null;
  }

  #apply(move) {
    this.stack.push({ fen: move.after, san: move.san, uci: uciOf(move) });
    for (const i of changedSquares(move)) this.tolerated.delete(i);
    this.excluded.clear();
    this.synced = true;
    this.#settled();
  }

  // Leitura com peso 0 é casa coberta: não conta. Sem nenhuma outra, vale o último valor confirmado.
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
      if (!votes.size) {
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

  #evaluate() {
    if (this.readings.length < this.options.minReadings) return;
    const { colors, unsure, covered } = this.#vote();
    // A primeira conferência precisa ver o tabuleiro, não só presumi-lo.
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
    this.proposal = null;
    this.problem = this.excluded.size
      ? `Volte as peças: ${this.differing.map(squareName).join(', ')}.` : 'Lance em andamento…';
    if (unsure.size > this.options.maxUnsure) return;

    // Quantas casas de um lance a leitura contradiz; `strict` exige vê-las todas.
    const compare = (before, move) => {
      const from = colorsOf(before);
      const to = colorsOf(move.after);
      let wrong = 0;
      let missing = 0;
      let right = 0;
      for (let i = 0; i < 64; i++) {
        if (from[i] !== to[i]) {
          if (unsure.has(i)) missing++;
          else if (colors[i] === to[i]) right++;
          else wrong++;
        } else if (!unsure.has(i) && colors[i] !== to[i] && colors[i] !== this.tolerated.get(i)) {
          return null;
        }
      }
      return { wrong, missing, right };
    };
    const strict = (c) => c && !c.wrong && !c.missing;

    const moves = legalMoves(this.fen).filter((m) => !this.excluded.has(uciOf(m)));
    const compared = moves.map((move) => ({ move, c: compare(this.fen, move) }));
    const exact = compared.filter(({ c }) => strict(c));
    if (exact.length === 1) return this.#apply(exact[0].move);
    if (!exact.length && this.#amend(compare, strict)) return;

    // Ambíguo ou perdido: depois de um tempo parado, pergunta ao usuário.
    if (this.excluded.size || this.lastT - this.since < this.options.lostMs) return;
    let near = exact;
    if (!near.length) near = compared.filter(({ c }) => c && c.right && !c.wrong); // só há dúvida
    if (!near.length) near = compared.filter(({ c }) => c && c.right && c.wrong + c.missing <= 1);
    this.choices = near.map(({ move }) => ({ san: move.san, ucis: [uciOf(move)] }));
    if (!exact.length && !unsure.size) {
      const pairs = this.#twoMoves(colors);
      if (pairs.length === 1) {
        this.proposal = pairs[0].ucis;
        this.choices = [pairs[0]];
      }
    }
    const names = this.differing.map(squareName).join(', ');
    this.problem = this.choices.length
      ? `Qual foi o lance? Casas diferentes: ${names}.`
      : `Não entendi o lance. Casas diferentes: ${names}.`;
  }

  // O último lance ainda pode estar sendo ajustado: torre antes do rei no roque,
  // peça arrastada até outra casa, ou lance desfeito no tabuleiro.
  #amend(compare, strict) {
    const last = this.stack.at(-1);
    // Depois de retomar, primeiro o tabuleiro precisa conferir; diferença não desfaz lance sozinha.
    if (this.stack.length < 2 || last.edited || this.excluded.size || (this.resumed && !this.synced)) return false;
    const before = this.stack.at(-2).fen;
    const found = legalMoves(before).filter((m) => uciOf(m) !== last.uci && strict(compare(before, m)));
    const undone = colorsOf(before);
    const current = colorsOf(this.fen);
    const { colors, unsure } = this.#vote();
    // Voltar exige ver as casas do último lance; as outras podem estar em dúvida.
    const back = undone.every((color, i) => (unsure.has(i)
      ? color === current[i]
      : colors[i] === color || colors[i] === this.tolerated.get(i)));
    if (found.length + back !== 1) return false;
    this.#cut(this.stack.length - 1);
    if (found.length) this.#apply(found[0]);
    else this.#settled();
    return true;
  }

  #twoMoves(colors) {
    const key = colors.join();
    if (this.pairs?.key === key && this.pairs.fen === this.fen) return this.pairs.found;
    const found = [];
    const agrees = (fen) => colorsOf(fen).every((color, i) => color === colors[i] || colors[i] === this.tolerated.get(i));
    for (const first of legalMoves(this.fen)) {
      for (const second of legalMoves(first.after)) {
        if (agrees(second.after)) {
          found.push({ san: `${first.san} ${second.san}`, ucis: [uciOf(first), uciOf(second)] });
        }
      }
    }
    // Promoções diferentes dão as mesmas cores: fica a dama.
    const unique = found.filter((f) => !f.ucis.some((u) => u.length === 5 && u[4] !== 'q'));
    this.pairs = { key, fen: this.fen, found: unique };
    return unique;
  }
}

// Lances legais, com uma entrada só por promoção (a imagem não diz a peça: assume dama).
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

// Aceita {color, pColor} (modo partida) ou, na falta, {piece, p}.
function normalize(reading) {
  if (!Number.isFinite(reading?.t) || reading.squares?.length !== 64) return null;
  const squares = reading.squares.map((s) => (s?.color !== undefined
    ? { color: s.color, p: s.pColor }
    : { color: colorOf(s?.piece), p: s?.p }));
  return squares.every((s) => [null, 'w', 'b'].includes(s.color) && s.p >= 0 && s.p <= 1) ? squares : null;
}
