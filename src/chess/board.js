// Board utilities. Lists of 64 squares in FEN order: 0 = a8, 63 = h1.

/** @typedef {"P"|"N"|"B"|"R"|"Q"|"K"|"p"|"n"|"b"|"r"|"q"|"k"|null} Piece */

export const PIECES = ['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];
const FILES = 'abcdefgh';

export const squareName = (i) => FILES[i % 8] + (8 - Math.floor(i / 8));
export const squareIndex = (name) => (8 - Number(name[1])) * 8 + FILES.indexOf(name[0]);
export const isWhite = (piece) => piece === piece.toUpperCase();

/** @param {Piece[]} board */
export function toPlacement(board) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (const piece of board.slice(r * 8, r * 8 + 8)) {
      if (!piece) { empty++; continue; }
      if (empty) row += empty;
      empty = 0;
      row += piece;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

/** @returns {Piece[]} */
export function fromPlacement(placement) {
  const board = [];
  for (const c of placement.split(' ')[0]) {
    if (c === '/') continue;
    if (c >= '1' && c <= '8') board.push(...Array(Number(c)).fill(null));
    else board.push(c);
  }
  return board;
}

// Castling and en passant do not show in the image; the default is "-".
export const toFen = (board, turn, castling = '-', enPassant = null) =>
  `${toPlacement(board)} ${turn} ${castling} ${enPassant ?? '-'} 0 1`;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
