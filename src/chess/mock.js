// Leituras simuladas, no formato BoardReading, para testar sem câmera nem modelo.
import { fromPlacement, isWhite, squareIndex } from './board.js';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

const colorOf = (piece) => (piece ? (isWhite(piece) ? 'w' : 'b') : null);

/**
 * Leitura completa (tipo e cor), para o modo livre.
 * @param {string} placement primeira parte de um FEN
 * @param {{frameId?: number, t?: number, p?: number, override?: Record<string, [string|null, number]>}} [options]
 */
export function reading(placement, { frameId = 0, t = frameId * 100, p = 0.95, override = {} } = {}) {
  const squares = fromPlacement(placement).map((piece) => ({ color: colorOf(piece), pColor: p, piece, p }));
  for (const [square, [piece, q]] of Object.entries(override)) {
    squares[squareIndex(square)] = { color: colorOf(piece), pColor: q, piece, p: q };
  }
  return { type: 'boardReading', frameId, t, squares };
}

/** Como o modelo do modo partida: só a cor, sem o tipo da peça. */
export function colorReading(placement, options) {
  const full = reading(placement, options);
  full.squares = full.squares.map(({ color, pColor }) => ({ color, pColor, piece: null, p: 0 }));
  return full;
}
