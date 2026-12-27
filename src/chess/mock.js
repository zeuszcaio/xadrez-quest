// Simulated readings, in the BoardReading format, to test without camera or model.
import { fromPlacement, isWhite, squareIndex } from './board.js';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

const colorOf = (piece) => (piece ? (isWhite(piece) ? 'w' : 'b') : null);

/**
 * Full reading (type and color), for free mode.
 * @param {string} placement first part of a FEN
 * @param {{frameId?: number, t?: number, p?: number, override?: Record<string, [string|null, number]>}} [options]
 */
export function reading(placement, { frameId = 0, t = frameId * 100, p = 0.95, override = {} } = {}) {
  const squares = fromPlacement(placement).map((piece) => ({ color: colorOf(piece), pColor: p, piece, p }));
  for (const [square, [piece, q]] of Object.entries(override)) {
    squares[squareIndex(square)] = { color: colorOf(piece), pColor: q, piece, p: q };
  }
  return { type: 'boardReading', frameId, t, squares };
}

/** Like the game-mode model: only the color, without the piece type. */
export function colorReading(placement, options) {
  const full = reading(placement, options);
  full.squares = full.squares.map(({ color, pColor }) => ({ color, pColor, piece: null, p: 0 }));
  return full;
}
