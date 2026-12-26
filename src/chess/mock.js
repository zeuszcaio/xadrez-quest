// Leituras simuladas, no formato BoardReading, para testar sem câmera nem modelo.
import { fromPlacement, squareIndex } from './board.js';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

/**
 * @param {string} placement primeira parte de um FEN
 * @param {{frameId?: number, t?: number, p?: number, override?: Record<string, [string|null, number]>}} [options]
 */
export function reading(placement, { frameId = 0, t = frameId * 100, p = 0.95, override = {} } = {}) {
  const squares = fromPlacement(placement).map((piece) => ({ piece, p }));
  for (const [square, [piece, q]] of Object.entries(override)) squares[squareIndex(square)] = { piece, p: q };
  return { type: 'boardReading', frameId, t, squares };
}
