// Modo partida: parte de uma posição conhecida e deduz cada lance pelas cores lidas (vazia, branca,
// preta). O tipo da peça vem do histórico, não da imagem.
//
// O leitor de cor erra, e erra sempre nas mesmas casas. Por isso nada exige as 64 casas certas:
// cada casa é comparada com o que se lia nela na última posição confirmada (a "referência",
// calibrada na posição inicial), e um lance só entra quando cada casa que ele muda passa a se
// parecer mais com o estado novo do que com o antigo.
import { Chess } from './vendor/chess.js/chess.js';
import { START_FEN, fromPlacement, isWhite, squareIndex, squareName } from './board.js';
import { illegalReason, validCastling } from './rules.js';

const DEFAULTS = {
  window: 10,      // leituras consideradas
  minReadings: 6,  // mínimo para concluir qualquer coisa
  calibration: 16, // leituras somadas na calibração da posição inicial
  settle: 3,       // o mesmo lance precisa vencer em tantas leituras seguidas
  gain: 0.5,       // quanto cada casa do lance precisa preferir o estado novo (log-verossimilhança)
  change: 1.2,     // quanto uma casa precisa fugir da referência para contar como diferente
  margin: 1.0,     // vantagem sobre o segundo lance, abaixo disso é ambíguo
  adapt: 0.05,     // velocidade com que a referência acompanha a luz
  maxBad: 8,       // quadro com mais casas estranhas que isto (mão na frente) é ignorado
  maxSkipped: 20,  // depois de tantos quadros ignorados seguidos, o tabuleiro mudou mesmo
  maxGapMs: 3000,  // pausa maior que isto descarta as leituras antigas
  lostMs: 2500,    // diferença parada por este tempo: oferece opções ao usuário
};

// Distribuições de leitura: [vazia, branca, preta].
const KINDS = [null, 'w', 'b'];
const PRIOR = { null: [0.96, 0.02, 0.02], w: [0.04, 0.9, 0.06], b: [0.04, 0.06, 0.9] };
const SHADE = (i) => (Math.floor(i / 8) + (i % 8)) % 2; // 0 = casa clara

const score = (seen, expected) => seen.reduce((sum, v, k) => sum + v * Math.log(Math.max(expected[k], 0.03)), 0);
const mix = (a, b, weight) => a.map((v, k) => v * weight + b[k] * (1 - weight));
const occupied = (dist) => dist[0] < 0.5;
// Referência de uma casa a partir do que se viu: numa casa com peça, nunca dá a outra cor
// por impossível, porque poucas leituras não mostram quanto ela erra.
const learned = (seen) => (occupied(seen) ? mix(seen, [0.04, 0.48, 0.48], 0.8) : mix(seen, PRIOR.null, 0.8));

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
    this.ref = colorsOf(clean.fen).map((color) => PRIOR[color]); // o que se espera ler em cada casa
    this.alt = new Map(); // casa -> outra leitura aceita (depois de um lance informado à mão)
    this.excluded = new Set();  // lances desfeitos: não redetectar até o tabuleiro voltar
    this.readings = [];
    this.lastT = 0;
    this.skipped = 0;
    this.synced = false;        // cores calibradas com o tabuleiro visto?
    this.sample = [];
    this.#settled();
    return null;
  }

  get fen() { return this.stack.at(-1).fen; }
  get history() { return this.stack.slice(1).map((entry) => entry.san); }
  get turn() { return this.fen.split(' ')[1]; }

  push(reading) {
    const squares = normalize(reading);
    if (!squares || (this.lastT && reading.t <= this.lastT)) return false;
    if (this.lastT && reading.t - this.lastT > this.options.maxGapMs) {
      this.readings = [];
      this.since = null;
    }
    this.lastT = reading.t;
    if (this.synced && this.#strange(squares).length > this.options.maxBad) {
      if (++this.skipped <= this.options.maxSkipped) return true;
    } else this.skipped = 0;
    this.readings.push(squares);
    if (this.readings.length > this.options.window) this.readings.shift();
    this.#evaluate();
    return true;
  }

  // Casas em que esta leitura, sozinha, é muito improvável.
  #strange(squares) {
    const out = [];
    squares.forEach(({ color }, i) => {
      const k = KINDS.indexOf(color);
      if (Math.max(this.ref[i][k], this.alt.get(i)?.[k] ?? 0) < 0.1) out.push(i);
    });
    return out;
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
    const seen = this.#window();
    this.stack.length = at;
    const changed = changedSquares(move);
    this.#apply(move, this.#expect(colorsOf(move.after), changed));
    // O lance pode já estar no tabuleiro (numa casa mal lida) ou ainda por fazer.
    if (seen) for (const i of changed) this.alt.set(i, seen[i]);
    return true;
  }

  /** Aceita a proposta de dois lances. */
  playProposal() {
    for (const uci of this.proposal ?? []) this.playMove(uci);
  }

  undoMove() {
    if (this.stack.length < 2) return false;
    const undone = this.stack.pop();
    this.excluded.add(undone.uci);
    this.ref = undone.ref;
    this.alt = undone.alt;
    this.#settled();
    return true;
  }

  /** "Está certo assim": o que se lê agora é o normal destas casas. */
  accept() {
    const seen = this.#window();
    if (seen) {
      const truth = colorsOf(this.fen);
      if (!this.synced) this.ref = seen.map(learned);
      for (const i of this.differing.length ? this.differing : truth.keys()) {
        this.ref[i] = PRIOR[truth[i]];
        this.alt.set(i, seen[i]);
      }
      this.synced = true;
    }
    this.excluded.clear();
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
    const reason = this.#replace(`${placement} ${turn} ${validCastling(board, castling)} - 0 1`);
    if (!reason) {
      const i = squareIndex(square);
      this.ref[i] = this.#expect(colorsOf(this.fen), [i])[i];
      this.alt.delete(i);
    }
    return !reason;
  }

  setTurn(turn) {
    if ((turn !== 'w' && turn !== 'b') || turn === this.turn) return false;
    const [placement, , castling] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${castling} - 0 1`);
  }

  setCastling(castling) {
    if (!/^(-|K?Q?k?q?)$/.test(castling) || !castling) return false;
    const [placement, turn, , enPassant] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${validCastling(fromPlacement(placement), castling)} ${enPassant} 0 1`);
  }

  setEnPassant(square) {
    if (square !== null && !/^[a-h][36]$/.test(square)) return false;
    const [placement, turn, castling] = this.fen.split(' ');
    return !this.#replace(`${placement} ${turn} ${castling} ${square ?? '-'} 0 1`);
  }

  state() {
    const board = fromPlacement(this.fen);
    let uncertain = this.differing;
    let reason = this.problem;
    if (this.readings.length < this.options.minReadings) {
      // Fora da vista ou voltando: a posição vale até a primeira leitura diferente.
      uncertain = this.synced ? [...new Set(this.readings.flatMap((squares) => this.#strange(squares)))] : [];
      reason = uncertain.length ? 'Olhando o tabuleiro…' : null;
    }
    if (!reason && !this.synced) reason = 'Mostre o tabuleiro para a câmera.';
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
  #replace(fen) {
    const clean = sanitize(fen);
    if (!clean.fen) return clean.reason;
    this.stack[this.stack.length - 1] = { ...this.stack.at(-1), fen: clean.fen, edited: true };
    this.#settled();
    return null;
  }

  #settled() {
    this.differing = [];
    this.problem = null;
    this.choices = [];
    this.proposal = null;
    this.since = null;
    this.candidate = null;
  }

  // Entra um lance; `ref` é o que se passa a esperar. A entrada guarda a referência anterior.
  #apply(move, ref) {
    this.stack.push({ fen: move.after, san: move.san, uci: uciOf(move), ref: this.ref, alt: this.alt });
    this.ref = ref;
    this.alt = new Map(this.alt);
    for (const i of changedSquares(move)) this.alt.delete(i);
    this.excluded.clear();
    this.synced = true;
    this.#settled();
  }

  // Como se lê uma cor neste tipo de casa, pelo que as outras casas já mostraram.
  #typical(color, shade) {
    let sum = PRIOR[color];
    let n = 1;
    colorsOf(this.fen).forEach((truth, i) => {
      if (truth !== color || SHADE(i) !== shade) return;
      sum = sum.map((v, k) => v + this.ref[i][k]);
      n++;
    });
    return sum.map((v) => v / n);
  }

  // Referência depois de um lance: nas casas que mudam, o típico da cor que chega.
  #expect(colors, changed, seen) {
    const ref = [...this.ref];
    for (const i of changed) {
      const typical = this.#typical(colors[i], SHADE(i));
      ref[i] = seen ? mix(learned(seen[i]), typical, 0.6) : typical;
    }
    return ref;
  }

  // Fração de cada leitura por casa na janela, pesada por pColor.
  #window() {
    return this.readings.length < this.options.minReadings ? null : this.#distribution(this.readings);
  }

  #distribution(readings) {
    return Array.from({ length: 64 }, (_, i) => {
      const sum = [0, 0, 0];
      for (const squares of readings) sum[KINDS.indexOf(squares[i].color)] += squares[i].p;
      const total = sum[0] + sum[1] + sum[2];
      return total ? sum.map((v) => v / total) : [...this.ref[i]];
    });
  }

  // Primeira calibração: a ocupação precisa conferir casa a casa; as cores, na maioria.
  // Usa mais leituras que o resto, porque tudo depois é comparado com ela.
  #calibrate() {
    this.sample.push(this.readings.at(-1));
    if (this.sample.length > this.options.calibration) this.sample.shift();
    if (this.sample.length < this.options.calibration) return;
    const seen = this.#distribution(this.sample);
    const truth = colorsOf(this.fen);
    const wrong = truth.map((color, i) => (occupied(seen[i]) === (color !== null) ? -1 : i)).filter((i) => i >= 0);
    const pieces = truth.map((_, i) => i).filter((i) => truth[i]);
    const swapped = pieces.filter((i) => seen[i][KINDS.indexOf(truth[i])] < 0.3);
    if (!wrong.length && swapped.length <= pieces.length * 0.4) {
      this.ref = seen.map(learned);
      this.synced = true;
      this.#settled();
      return;
    }
    this.differing = wrong.length ? wrong : swapped;
    this.problem = wrong.length
      ? `Confira as peças: ${wrong.map(squareName).join(', ')}.`
      : 'As cores não conferem. O lado das brancas está certo?';
  }

  #evaluate() {
    if (!this.synced) return this.#calibrate();
    const seen = this.#window();
    if (!seen) return;

    const types = [0, 1].map((shade) => KINDS.map((color) => this.#typical(color, shade)));
    // Quanto a casa se parece com o esperado, numa posição (referência e leitura alternativa).
    const fit = (i, ref, alt) => Math.max(score(seen[i], ref[i]), alt.has(i) ? score(seen[i], alt.get(i)) : -Infinity);
    // Numa casa em que o leitor sempre mistura as duas cores, só a ocupação conta.
    const unreadable = (i, ref) => Math.min(ref[i][1], ref[i][2]) > 0.18 && occupied(seen[i]);
    const off = (ref, alt) => [...seen.keys()].filter((i) => !unreadable(i, ref) &&
      Math.max(...types[SHADE(i)].map((q) => score(seen[i], q))) - fit(i, ref, alt) > this.options.change);
    const differing = off(this.ref, this.alt);

    if (!differing.length) {
      this.excluded.clear();
      this.#settled();
      // Só onde todas as leituras mostram a ocupação esperada: uma peça saindo não vira "normal".
      const truth = colorsOf(this.fen);
      this.ref = this.ref.map((ref, i) => (this.readings.every((squares) => (squares[i].color === null) === (truth[i] === null))
        ? mix(seen[i], ref, this.options.adapt) : ref));
      // A leitura alternativa deixa de valer quando a casa volta a mostrar o normal.
      for (const [i, alt] of this.alt) if (score(seen[i], this.ref[i]) - score(seen[i], alt) > 1) this.alt.delete(i);
      return;
    }
    this.differing = differing;
    this.since ??= this.lastT;
    this.choices = [];
    this.proposal = null;
    this.problem = this.excluded.size
      ? `Volte as peças: ${differing.map(squareName).join(', ')}.` : 'Lance em andamento…';

    // Compara a leitura com um lance feito a partir de uma posição (`fen`, `ref`, `alt`).
    const compare = (from, move, others) => {
      const before = colorsOf(from.fen);
      const after = colorsOf(move.after);
      const c = { move, wrong: 0, right: 0, other: 0, total: 0 };
      for (let i = 0; i < 64; i++) {
        if (before[i] === after[i]) continue;
        const gain = score(seen[i], types[SHADE(i)][KINDS.indexOf(after[i])]) - fit(i, from.ref, from.alt);
        if (gain > this.options.gain) c.right++;
        else c.wrong++;
        c.total += gain;
      }
      c.other = others.filter((i) => before[i] === after[i]).length;
      return c;
    };
    const strict = (c) => !c.wrong && !c.other;
    const now = { fen: this.fen, ref: this.ref, alt: this.alt };

    const moves = legalMoves(this.fen).filter((m) => !this.excluded.has(uciOf(m)));
    const compared = moves.map((move) => compare(now, move, differing));
    const exact = compared.filter(strict).sort((a, b) => b.total - a.total);
    if (exact.length && (exact.length === 1 || exact[0].total - exact[1].total > this.options.margin)) {
      const { move } = exact[0];
      if (!this.#settledOn(uciOf(move))) return;
      return this.#apply(move, this.#expect(colorsOf(move.after), changedSquares(move), seen));
    }
    if (!exact.length && this.#amend(seen, compare, strict, off)) return;
    if (!exact.length) this.candidate = null;

    // Ambíguo ou perdido: depois de um tempo parado, pergunta ao usuário.
    if (this.excluded.size || this.lastT - this.since < this.options.lostMs) return;
    let near = exact;
    if (!near.length) {
      near = compared.filter((c) => !c.other && c.right && c.wrong <= 1);
      const best = Math.max(...near.map((c) => c.total));
      near = near.filter((c) => c.total > best - 1.5);
    }
    this.choices = near.map(({ move }) => ({ san: move.san, ucis: [uciOf(move)] }));
    if (!exact.length) {
      const pairs = this.#twoMoves(seen, types, fit, differing);
      if (pairs.length === 1) {
        this.proposal = pairs[0].ucis;
        this.choices = [pairs[0]];
      }
    }
    const names = differing.map(squareName).join(', ');
    this.problem = this.choices.length
      ? `Qual foi o lance? Casas diferentes: ${names}.`
      : `Não entendi o lance. Casas diferentes: ${names}.`;
  }

  // O mesmo vencedor por `settle` leituras seguidas: peça ainda na mão não vira lance.
  #settledOn(id) {
    this.candidate = this.candidate?.id === id ? { id, n: this.candidate.n + 1 } : { id, n: 1 };
    return this.candidate.n >= this.options.settle;
  }

  // O último lance ainda pode estar sendo ajustado: torre antes do rei no roque,
  // peça arrastada até outra casa, ou lance desfeito no tabuleiro.
  #amend(seen, compare, strict, off) {
    const last = this.stack.at(-1);
    if (this.stack.length < 2 || last.edited || this.excluded.size) return false;
    const before = { fen: this.stack.at(-2).fen, ref: last.ref, alt: last.alt };
    const differing = off(before.ref, before.alt);
    const found = legalMoves(before.fen).filter((m) => uciOf(m) !== last.uci)
      .map((move) => compare(before, move, differing)).filter(strict);
    // Voltar exige ver cada casa do último lance claramente como era antes.
    const previous = colorsOf(before.fen);
    const current = colorsOf(this.fen);
    const back = !differing.length && previous.every((color, i) => color === current[i] ||
      score(seen[i], before.ref[i]) - score(seen[i], this.ref[i]) > this.options.gain);
    if (found.length + back !== 1) return false;
    if (!this.#settledOn(back ? 'back' : `amend ${uciOf(found[0].move)}`)) return true;
    this.stack.pop();
    this.ref = before.ref;
    this.alt = before.alt;
    if (found.length) {
      const { move } = found[0];
      this.#apply(move, this.#expect(colorsOf(move.after), changedSquares(move), seen));
    } else this.#settled();
    return true;
  }

  #twoMoves(seen, types, fit, differing) {
    const current = colorsOf(this.fen);
    const found = [];
    for (const first of legalMoves(this.fen)) {
      for (const second of legalMoves(first.after)) {
        const after = colorsOf(second.after);
        const explains = after.every((color, i) => (color === current[i]
          ? !differing.includes(i)
          : score(seen[i], types[SHADE(i)][KINDS.indexOf(color)]) - fit(i, this.ref, this.alt) > this.options.gain));
        if (explains) found.push({ san: `${first.san} ${second.san}`, ucis: [uciOf(first), uciOf(second)] });
      }
    }
    return found;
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
