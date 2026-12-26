// Formatos das interfaces entre módulos (v3.1) usados por este módulo. Só tipos.

/** @typedef {{piece: string|null, p: number}} SquareReading */
/** @typedef {{type: "boardReading", frameId: number, t: number, squares: SquareReading[]}} BoardReading */
/** @typedef {{type: "position", positionId: number, t: number, fen: string, turn: "w"|"b"|null,
 *             status: "confirmed"|"uncertain", uncertain: string[], corrected: string[]}} Position */
/** @typedef {{type: "moveHint", positionId: number, fen: string, from: string, to: string,
 *             promotion: string|null, uci: string, san: string, scoreCp: number|null,
 *             mate: number|null, depth: number}} MoveHint */
/** @typedef {{type: "clearHint", positionId: number,
 *             reason: "changed"|"uncertain"|"noTurn"|"invalid"|"gameOver"}} ClearHint */
/** @typedef {{type: "command", t: number, name: string}} UserCommand */

export {};
