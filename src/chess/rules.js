// Regras, via chess.js: a posição é jogável? houve um lance? como se escreve em português?
import { Chess, validateFen } from './vendor/chess.js/chess.js';
import { fromPlacement, squareIndex, toFen, toPlacement } from './board.js';

/** @returns {string|null} motivo, em português, de a posição não poder ser analisada */
export function illegalReason(fen) {
  const [placement, turn] = fen.split(' ');
  const board = fromPlacement(placement);
  const count = (piece) => board.filter((p) => p === piece).length;
  if (count('K') !== 1) return count('K') ? 'Há mais de um rei branco.' : 'Falta o rei branco.';
  if (count('k') !== 1) return count('k') ? 'Há mais de um rei preto.' : 'Falta o rei preto.';
  if ([...board.slice(0, 8), ...board.slice(56)].some((p) => p === 'P' || p === 'p')) {
    return 'Há um peão na primeira ou na última fileira.';
  }
  for (const [pawn, side] of [['P', 'brancos'], ['p', 'pretos']]) {
    if (count(pawn) > 8) return `Há mais de 8 peões ${side}.`;
  }
  // Peça além das iniciais só existe por promoção, e o Stockfish trava com mais que isso.
  for (const [own, side] of [['PQRBN', 'brancas'], ['pqrbn', 'pretas']]) {
    const [pawn, ...officers] = own;
    const extra = officers.reduce((sum, piece, i) => sum + Math.max(0, count(piece) - [1, 2, 2, 2][i]), 0);
    if (extra > 8 - count(pawn)) return `Há peças ${side} demais para uma partida.`;
  }
  const valid = validateFen(fen);
  if (!valid.ok) return 'Posição inválida.';
  // Quem acabou de jogar não pode ter deixado o próprio rei em xeque.
  const chess = new Chess(fen);
  const waiting = turn === 'w' ? 'b' : 'w';
  const king = chess.findPiece({ type: 'k', color: waiting })[0];
  if (chess.isAttacked(king, turn)) {
    return `O rei ${waiting === 'w' ? 'branco' : 'preto'} está em xeque e não é a vez dele. Confira a vez.`;
  }
  return null;
}

/** Só os direitos de roque compatíveis com reis e torres nas casas de origem. */
export function validCastling(board, castling) {
  const home = { K: ['K', 'e1', 'R', 'h1'], Q: ['K', 'e1', 'R', 'a1'], k: ['k', 'e8', 'r', 'h8'], q: ['k', 'e8', 'r', 'a8'] };
  const kept = [...castling].filter((right) => {
    const [king, k, rook, r] = home[right] ?? [];
    return king && board[squareIndex(k)] === king && board[squareIndex(r)] === rook;
  });
  return kept.join('') || '-';
}

/** A casa de en passant, se um peão acabou de poder passar por ela; senão null. */
export function validEnPassant(board, turn, square) {
  if (!square || square[1] !== (turn === 'w' ? '6' : '3')) return null;
  const pawn = `${square[0]}${turn === 'w' ? '5' : '4'}`;
  return !board[squareIndex(square)] && board[squareIndex(pawn)] === (turn === 'w' ? 'p' : 'P') ? square : null;
}

/**
 * Procura o lance legal que leva de `previous` ao tabuleiro `board`. Sem `colors`, testa
 * primeiro a vez conhecida, depois a outra. Para reconhecer, aceita qualquer roque que as peças permitam.
 * @returns {{turn: "w"|"b", enPassant: string|null}|null} estado depois do lance
 */
export function findMove(previous, board, colors) {
  const placement = toPlacement(board);
  const first = previous.turn ?? 'w';
  for (const color of colors ?? [first, first === 'w' ? 'b' : 'w']) {
    const enPassant = validEnPassant(previous.board, color, previous.enPassant);
    const fen = toFen(previous.board, color, validCastling(previous.board, 'KQkq'), enPassant);
    if (illegalReason(fen)) continue;
    const move = new Chess(fen).moves({ verbose: true }).find((m) => m.after.split(' ')[0] === placement);
    if (!move) continue;
    const [, turn, , next] = move.after.split(' ');
    return { turn, enPassant: next === '-' ? null : next };
  }
  return null;
}

/** @returns {"mate"|"afogamento"|null} */
export function gameOver(fen) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return 'mate';
  if (chess.isStalemate()) return 'afogamento';
  return null;
}

/** Casas para onde a peça em `square` pode ir. */
export function destinations(fen, square) {
  return new Chess(fen).moves({ square, verbose: true }).map((move) => move.to);
}

/** Valida o lance do motor e devolve os dados dele, ou null se for ilegal. */
export function describeUci(fen, uci) {
  const chess = new Chess(fen);
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci[4] ?? null;
  try {
    const move = chess.move({ from, to, promotion: promotion ?? undefined });
    return { from, to, promotion, san: move.san };
  } catch {
    return null;
  }
}

const NAMES = { p: 'Peão', n: 'Cavalo', b: 'Bispo', r: 'Torre', q: 'Dama', k: 'Rei' };

/** "Nxf3+" -> "Cxf3+" (R D T B C, como se anota em português) */
export const sanPt = (san) => san.replace(/[KQRN]/g, (c) => ({ K: 'R', Q: 'D', R: 'T', N: 'C' })[c]);

/** Frase para ensinar: "Cavalo de g1 para f3". */
export function sentencePt(hint) {
  if (hint.san.startsWith('O-O-O')) return 'Roque grande';
  if (hint.san.startsWith('O-O')) return 'Roque pequeno';
  const piece = fromPlacement(hint.fen)[squareIndex(hint.from)];
  let text = `${NAMES[piece.toLowerCase()]} de ${hint.from} para ${hint.to}`;
  if (hint.san.includes('x')) text += ', capturando';
  if (hint.promotion) text += `, vira ${NAMES[hint.promotion].toLowerCase()}`;
  if (hint.san.endsWith('#')) text += ', xeque-mate';
  else if (hint.san.endsWith('+')) text += ', xeque';
  return text;
}
