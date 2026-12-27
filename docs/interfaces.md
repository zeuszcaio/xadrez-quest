# Interfaces between modules (v5)

Flow: camera frame → corners → FEN position → move → arrow.
Each module works with simulated data in this format, without waiting for the others.
Changing a format: tell whoever produces and consumes it first.

## Conventions
- JavaScript ES modules with JSDoc types. Every message is a plain object with `type`, suitable for `postMessage`.
- The main page (Camera and AR) passes messages between the modules.
- Time `t`: milliseconds of the main page's `performance.now()`. Whoever receives it passes on the original frame's `t` and `frameId`.
- Pixels: origin at the top left corner of the frame, at the resolution stated in it.
- Squares: text such as `"e4"`. Lists of 64 follow FEN order: 0 = a8, 7 = h8, 56 = a1, 63 = h1.
- Pieces: `PNBRQK` white, `pnbrqk` black, `null` = empty square.

## Formats
```js
// 1. Camera → Vision and Model (a copy of the bitmap for each; see "Frame queue")
Frame = { type: "frame", frameId, t, width, height, image: ImageBitmap }

// 2. Vision and Model → Camera: done or dropped, ready for another
FrameDone = { type: "frameDone", from: "vision" | "model", frameId, dropped: boolean }

// 3. Vision → Model. Vision answers EVERY frame it receives, even without finding the board.
BoardCorners = { type: "boardCorners", frameId, t,
                 corners: [[x,y] x4] | null,   // outer corners of the squares, without the border
                 oriented: boolean,            // true: order a8, h8, h1, a1
                 confidence: 0..1, source: "markers" | "lines" | "manual",
                 stable: boolean }             // false: board moving or covered (hand)

// 4. Model → Chess (reading of a single frame, 64 items)
// color/pColor: empty, white or black, without the type. This is what game mode uses. piece/p may be null in that mode.
BoardReading = { type: "boardReading", frameId, t,
                 squares: [{ color: "w" | "b" | null, pColor: 0..1, piece: "P"|...|null, p: 0..1 }] }

// 4b. Model → page: suggestion of white's side, only with oriented: false and when one rotation stands out.
// The page shows the result, asks for confirmation and then sends setWhiteSide to Vision.
WhiteSide = { type: "whiteSide", frameId, whiteEdge: 0..3, confidence: 0..1 }

// 5. Chess → panel and AR, after confirming over several frames. positionId only grows.
// turn null = unknown turn: the interface asks for it. In that case the FEN carries "w" only to be valid; do not use it.
Position = { type: "position", positionId, t, fen, turn: "w" | "b" | null, status: "confirmed" | "uncertain",
             mode: "game" | "free", history: ["e4", "e5"], options: ["Nf3"],
             uncertain: ["e4"], corrected: ["d5"] }

// 6. Chess → AR and panel. scoreCp and mate: from the point of view of the side to move; one of them is null.
MoveHint = { type: "moveHint", positionId, fen, from: "g1", to: "f3", promotion: "q" | null,
             uci: "g1f3", san: "Nf3", scoreCp: number | null, mate: number | null, depth }

// 7. Chess → AR and panel: erase the arrow and the move
ClearHint = { type: "clearHint", positionId, reason: "changed" | "uncertain" | "noTurn" | "invalid" | "gameOver" }

// 8. AR: board in headset space (meters), calibrated by the user, order a8, h8, h1, a1
BoardPose = { type: "boardPose", t, corners: [{x,y,z} x4], tracked: boolean }

// 9. User → owner given in the command table
UserCommand = { type: "command", t, name, ...data }
```

## Orientation: which corner is a8
- **With markers (default):** each ID has a fixed corner: 0 = a8, 1 = h8, 2 = h1, 3 = a1. A single readable ID is enough to orient. Vision sends `oriented: true`.
- **Without markers:** the lines give the 4 corners but not a8. Vision sends the corners clockwise in the image, starting at any of them, with `oriented: false`, until the user points out white's side.
- The user taps white's side. Side `k` goes from `corners[k]` to `corners[(k+1)%4]`, in frame `frameId`. So `corners[k]` = h1, `corners[k+1]` = a1, `corners[k+2]` = a8 and `corners[k+3]` = h8 (indices modulo 4).
- After that, Vision tracks the corners frame by frame. If it loses a board without markers, it goes back to `oriented: false` and asks again. It does not guess.
- Check: a1 and h8 are dark squares. This reveals a 90° rotation, but not a 180° one.
- With `oriented: false`, the Model does not send `BoardReading`; it can only suggest the side with `WhiteSide`.

## User commands
The AR interface (Camera and AR) creates the commands. The owner is whoever stores the value and applies it.

| `name` | Data | Owner | Effect |
|---|---|---|---|
| `setTurn` | `turn: "w" \| "b"` | Chess | Sets whose turn it is |
| `setPiece` | `square, piece` (`null` = empty) | Chess | Corrects the square |
| `clearPiece` | `square` | Chess | Undoes the correction |
| `setCastling` | `castling: "KQkq"` or `"-"` | Chess | Castling rights |
| `setEnPassant` | `square` or `null` | Chess | En passant square |
| `setWhiteSide` | `frameId, whiteEdge: 0..3` | Vision | Orients the board |
| `setCorners` | `frameId, corners` (a8, h8, h1, a1) | Vision | Manual corners, starting point for tracking |
| `startGame` | `fen` (optional; default: initial position) | Chess | Starts game mode, with the turn known |
| `playMove` | `uci` | Chess | The user states or chooses the move |
| `undoMove` | none | Chess | Takes back a move |
| `recalibrate` | `target: "image" \| "ar" \| "all"` | Vision (`image`), AR (`ar`) | Forgets the corners and asks again |

- **Turn:** starts with no value (`turn: null`), and without it there is no hint. If the change between two confirmed positions is a legal move, Chess switches the turn and updates castling and en passant by itself. If it is not, it goes back to `turn: null` and the interface asks again. A move in stages (piece in hand, captured piece already removed) also leaves `turn: null`, which returns by itself when the legal move is complete.
- **Castling and en passant:** start as `-`. A given en passant holds only for the current position.
- **Piece correction:** holds while the Model keeps giving the same reading on that square that was corrected. If the confirmed reading changes, the correction is dropped. If the corrected piece was read as empty, the correction is also dropped when the piece shows up on another square.
- Any command that changes the FEN produces a new `Position` and erases the previous hint.

## Game mode (phase 2 priority)
Chess starts from a known position and deduces each move by comparing the colors read with those each legal move would produce. The piece type comes from the history, not from the image.

- **Confirmed move:** only when a single legal move explains the reading, stable over several frames. Before that, nothing changes.
- **Capture:** the destination square changes color and the origin empties. Two captures can give the same reading; then the ambiguity rule applies.
- **Castling and en passant:** compared by the complete result (king and rook; captured pawn outside the destination square). With only part of the move made, Chess waits.
- **Promotion:** the image does not show the chosen piece. It assumes a queen and offers to change it.
- **Ambiguity:** `status: "uncertain"` and the possible moves in `options`; the user picks with `playMove`.
- **Lost sequence** (no legal move explains the stable reading): erases the hint, marks the differing squares in `uncertain` and tries two moves in a row. If only one sequence explains it, it proposes it to the user. Otherwise the user uses `undoMove`, `playMove`, `setPiece` or puts the pieces back.
- **Piece missing from the set:** `startGame` accepts a `fen` without it.
- `mode: "free"` is reading by piece type, for any position. Left for later.

### Color reading without the model
- **Calibrate:** on `startGame`, the page passes `Position` to the Model. With the initial position known and `stable: true` frames, it stores the appearance of empty, white and black on light and dark squares, under the current lighting. Hints only start after that.
- **Reference:** on each `confirmed` `Position` in game mode, passed on by the page, the Model stores the aligned image of each square. In later frames it compares square by square and reads again only what changed.
- **Drop:** with `stable: false`, the Model does not read and sends `FrameDone` with `dropped: true`. It also drops when too many squares change for one move.
- The result comes out in the same `BoardReading` (`color`, `pColor`); Chess is what matches it against legal moves.
- The method used is the one with fewer errors on the real photos: this one, the trained classifier or both together.

## Fixed board (v5, overrides anything different above)
The board does not move during the game. Calibration is done once and the head pose then says where it is.

```js
// Camera and AR → Vision, with each frame after calibration. Predicted corners, order a8, h8, h1, a1.
BoardPrior = { type: "boardPrior", frameId, t, corners: [[x,y] x4], sigmaPx: number }

// New fields in BoardCorners
{ source: "pose" | "lines" | "manual" | "markers",
  residualPx: number | null,   // mean distance between predicted and detected
  occluded: ["e4"] }           // covered squares; the rest of the frame still counts
```

- **Calibration:** 4 corners and white's side in AR space, stored in a WebXR anchor (persistent, if the browser allows). `BoardPose` comes from the anchor.
- **Prediction:** `BoardPose` + head pose at capture time + camera-to-head relation + camera lens = corners in the image. Capture time is `t` minus the video delay. The camera-to-head relation, lens and delay are estimated by comparing predicted and detected at several angles, and are saved.
- **Fine adjustment:** Vision looks for the lines only near the prediction. If it does not find them, it returns the prediction with `source: "pose"` instead of `null`.
- **Orientation:** after calibrating, `oriented` is always `true`. Looking away, leaving AR or reloading with a valid anchor never asks for white's side. Only `recalibrate` does.
- **Board moved:** high, stable `residualPx` over several sharp frames. The page offers to recalibrate, without erasing the game.
- **`stable`:** `false` only for a truly blurred frame or an almost fully covered board. A moving head alone does not count. Dropping is silent.
- **Covered squares:** the Model sends `pColor: 0` for them, and Chess keeps the last confirmed value.
- **Arrow:** drawn from `BoardPose`, with origin and destination highlighted. `ClearHint` still applies.

### History and resume
- Chess stores `{ startFen, moves: [uci], turn, corrections, orientation }` on every change and restores it on reload. A saved file of an unknown version is ignored, without breaking the page.
- `resumeGame` (owner: Chess) resumes the saved game; the first reading checks that the board matches it and, if not, shows the differing squares.

### Measures for each version
- Alignment error in pixels and as a fraction of a square, with a still and a moving head, and after standing up and coming back.
- Moves recognized, wrong and lost on the same set of simulated games. No version goes in if it makes this worse.

## Stale hint
- There is only a `MoveHint` for a `Position` with `status: "confirmed"`, a defined turn and a legal position.
- When the position changes, becomes `uncertain`, is invalid or the game has ended, Chess first sends `ClearHint`, stops the Stockfish search and only then recalculates, if it can.
- `ClearHint` carries the new `positionId`. AR and panel erase everything at once and ignore any `MoveHint` with a `positionId` lower than the last one seen.
- Before sending, Chess checks that the Stockfish result is still for the current `positionId`.
- A board out of view does not change the position: the hint stays. On return, the first different reading makes the position `uncertain` and erases the hint.
- `recalibrate` with `ar` or `tracked: false` hides the arrow (AR); the panel stays.

## Frame queue
There is no queue: each consumer holds at most **one** frame.

1. The Camera only creates a frame when Vision is free (it received its `FrameDone`). The Model gets a copy of the same frame only if it is also free; otherwise that frame goes to Vision alone.
2. What the camera captures while everyone is busy is not stored. The next send always uses the most recent image.
3. Each consumer calls `close()` on its copy and sends `FrameDone`, on success, drop or error.
4. **The Model keeps the bitmap in a single slot** until the `BoardCorners` with the same `frameId` arrives:
   - same `frameId`, with corners and `oriented: true`: reads the pieces, closes, `FrameDone`;
   - same `frameId`, without corners or `oriented: false`: suggests the side if it can, closes, `FrameDone` with `dropped: true`;
   - `BoardCorners` with a higher `frameId` than the stored one: the frame is late, close and drop;
   - `BoardCorners` with a lower `frameId`: ignore;
   - nothing within 500 ms: close and drop.
5. If `BoardCorners` arrives before the bitmap, the Model keeps only the last one received and uses it when the bitmap with the same `frameId` arrives.
6. With no `FrameDone` for 5 s, the Camera considers the Worker stuck and recreates it.

The times (500 ms and 5 s) are initial values, to be adjusted with headset measurements.

## Known limit
`BoardCorners` (pixels) and `BoardPose` (meters) are independent: the browser does not report the camera position. The arrow uses only `BoardPose`. If it turns out imprecise, there is the panel with the diagram, which uses only `Position`, `MoveHint` and `ClearHint`.

## Who owns which files
| Module | Files | Produces |
|---|---|---|
| Camera and AR | root (phase 1 page, `sw.js`, manifest, `LICENSE`, `vendor/`) and `src/ar/` | `Frame`, `BoardPose`, `UserCommand`, arrow |
| Vision | `src/vision/` | `BoardCorners`, `FrameDone` |
| Model | `src/model/`, `ml/` | `BoardReading`, `FrameDone`, ONNX file |
| Chess | `src/chess/` | `Position`, `MoveHint`, `ClearHint`, panel drawing |
| PWA | `src/pwa/`, `docs/` | cache of the full app, license survey |

The published ONNX lives in `src/model/`: the offline cache does not store `ml/`, which is only for data and training.

Each module keeps its tests and simulated data in its own folder. Anyone who needs to change a root file asks the Camera and AR module.

## Fast moves (Chess, 2026-12-26)
- `Position` gains `choices: [{san: "Nf3 Nc6", ucis: ["g1f3","b8c6"]}]` (`options` = the `san` values) and `lost: true` when the sequence is lost (`uncertain` = differing squares; the position and the move list continue).
- New commands (owner: Chess): `chooseOption {index}` applies the whole option; `continueFromBoard` adopts what the camera sees, without recalibrating.
- Single move: confirms with 3 of the last 4 readings (min. 300 ms). With no single move and the board still for 900 ms, it applies the only sequence of 2 (or 3) moves; if there is more than one, it shows the options.
