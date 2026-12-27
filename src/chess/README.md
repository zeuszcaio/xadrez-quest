# Chess module

Implements the "Chess" part of interfaces v4: takes `BoardReading` and `UserCommand`; produces
`Position`, `MoveHint`, `ClearHint` and a 1280×960 panel with a diagram and arrow. The panel text is in
Portuguese.

```js
import { createChess, PANEL_WIDTH, PANEL_HEIGHT } from './src/chess/index.js';

const canvas = document.createElement('canvas');
const chess = createChess({
  canvas,
  onDraw: () => { texture.needsUpdate = true; },          // texture in AR
  onMessage: (m) => { /* position, clearHint, moveHint */ },
});
chess.handle(boardReadingOrCommand);
chess.select(uv.x * PANEL_WIDTH, (1 - uv.y) * PANEL_HEIGHT); // controller ray on the panel
```

## Game mode (default)

Starts from the initial position (or from the `fen` of `startGame`) and deduces each move only from
empty, white or black squares.

- The move only goes in when a single legal move explains the reading; meanwhile the hint is erased.
- The last move can be adjusted on the pieces (rook before king, piece moved again, move undone).
- Stuck without an explanation for 2.5 s: the panel offers possible moves, or two moves in a row if
  that was it. You can also tap the piece and the destination, take back the move or say "Está certo"
  (it is right: a reading error).
- Promotion assumes a queen and offers to change it. A piece missing from the set: tap the square and
  choose "Vazia" (empty).

## History and resume

On every change the game is saved in `localStorage` (`xadrez-quest:partida`): starting position, moves,
turn, corrections and diagram orientation. On reload, `createChess` resumes it by itself; the
`resumeGame` command does the same. The resumed position is sent right away, for the Model to
calibrate, and the first reading shows the squares that do not match. "Nova partida" (new game) asks
for a second tap.

A square read with `pColor: 0` (covered) keeps the last confirmed value.

## Free mode (`mode: 'free'`, for later)

- The turn starts unknown and without it there is no hint. After a legal move it passes by itself.
  During a move in stages (piece in hand, captured piece already removed) it disappears and returns
  when the move is complete. While unknown, `Position.turn` is `null` and the FEN carries `w` only to be
  a valid FEN.
- Returning to an earlier position (move undone) restores the turn it had.
- If Stockfish stops or does not answer, the worker is replaced on the next request.
- Castling and en passant start as `-` and arrive by command; after that the module maintains them.
- A manual correction is dropped when the confirmed reading of the square changes. It is also dropped
  when the corrected piece, which the model read as empty, shows up on another square.
- Files the offline cache must include: every `.js` in this folder, `vendor/chess.js/chess.js` and
  `vendor/stockfish/stockfish-19-lite-single.{js,wasm}`.

Tests: `node --test src/chess/test/*.test.js`. Demo: serve the repository root
(`python3 -m http.server`) and open `/src/chess/demo.html`.

Licenses: chess.js 1.4.0 (BSD-2-Clause), Stockfish.js 19.0.2 (GPL-3.0).
