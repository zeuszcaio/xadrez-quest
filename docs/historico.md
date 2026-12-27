# Project history

From the first request to the version under test. All the work up to V2.0 was done on 2026-12-26
and V2.1 on 2026-12-27, and times are in Brasília time (UTC-3).

Each result says **where it was measured**:

- **Headset:** the project author tested it on a Meta Quest 3S.
- **Photos:** 9 photos taken by the Quest, almost all of the same starting position. They were also
  used to tune the code, so they do not measure how it does on new photos. The photos are not in the
  repository.
- **Simulated:** a computer, frames drawn by code or a WebXR emulator.

The app's interface is in Portuguese. Button and message names are quoted as they appear on screen.

## The request

A page that runs in the Quest 3S browser, sees a real chessboard, recognizes the pieces and shows the
best move, for practice only. No APK, Unity, backend or PC running; works offline after the first
load; one branch and one PR per phase; published on GitHub Pages.

The plan was approved with five adjustments: treat head movement as the main risk; also test in
phase 1 airplane mode, video in AR with a moving head, and the speed of a model; a recognition goal of
at most 1 wrong square per position (20 positions or more, 2 lighting conditions, photos not used in
training); training as its own phase; and the arrow landing on the right square after standing up and
coming back.

## Versions

Each publication to the site has a number, in order. The addresses did not change. A new publication
at the same address replaces the previous one.

| Version | Published (2026-12-26 unless noted) | Address | What it brought |
|---|---|---|---|
| V1.0 | 11:24 | `/` | Feasibility test (phase 1) |
| V1.1 | 11:50 | `/` | 1728×1728 resolution option in the test |
| V1.2 | 12:31 | `/partida/` | First playable game |
| V1.3 | 12:55 | `/etapa1/` | Low, draggable panels; white's side found automatically |
| V1.4 | 13:39 | `/treinador/` | One-time calibration, arrow, history, reading while moving |
| V1.5 | 14:36 | `/treinador-teste/` | Outline fixed (PR 16) |
| V1.6 | 14:44 | `/treinador-teste/` | Fast replies and "perdi a sequência" (lost track) (PR 17) |
| V1.7 | 16:51 | `/treinador-teste/` | Player's side, beeps, FEN, 1.5 s engine time, hand as a guide (PR 23) |
| V1.8 | 18:31 | `/treinador-teste/` | Viewing angle in the report and "Salvar diagnóstico" (save diagnostics) (PR 24) |
| V1.9 | 19:35 | `/treinador-teste/` | Outline seen from the side (PR 26) |
| V2.0 | 19:47 | `/treinador-teste/` | Retrained color reading (PR 25) |
| V2.1 | 2026-12-27, 17:52 | `/treinador-teste/` | "Lance inválido" (invalid move) warning (PR 28) |

## Phase 1: feasibility

[PR 1](https://github.com/zeuszcaio/xadrez-quest/pull/1), online at 11:24 (V1.0; V1.1, at 11:50,
only added a resolution).

**Headset (approved at 11:51):**

| Measure | Result |
|---|---|
| Camera inside AR | 1280×960, about 30 frames/s, longest pause 0.09 s with a moving head |
| AR | 87 frames/s on average, 58 minimum |
| Test model (WebGPU) | 116 to 137 ms per reading |
| Test model (WASM) | 227 to 940 ms |

Not tested: printed markers (there was no way to print them), heating and airplane mode.

## Phase 2: recognizing the moves

**The first model was not good enough.** The 13-class classifier, trained only on computer-generated
images ([PR 4](https://github.com/zeuszcaio/xadrez-quest/pull/4)), got 17.8 of 64 squares wrong on
average **on the photos**: every empty square right, but only 43% of the pieces.

**Decision: game mode.** Instead of identifying the type of each piece, the app starts from the
initial position, reads only "empty, white or black" and deduces the move from the rules. The 340
training photos that had been planned were not requested. The goal for recognition by piece type is
still not met.

Color reading with the old model got 4.6 squares wrong per photo, mostly white pieces on light squares
(39 right out of 72). With color calibration on the starting position and a smaller 3-class model, it
fell to 0.11 squares per photo **on the photos**
([PR 8](https://github.com/zeuszcaio/xadrez-quest/pull/8)).

**No markers.** The board is now found from its own lines
([PR 7](https://github.com/zeuszcaio/xadrez-quest/pull/7)): 9 of 9 **on the photos**.

The first playable game went out at 12:32 at `/partida/` (V1.2)
([PR 5](https://github.com/zeuszcaio/xadrez-quest/pull/5), with
[6](https://github.com/zeuszcaio/xadrez-quest/pull/6), 7 and 8). Before the test, pointing out white's
side (tapping the image) proved confusing; the next version finds the side from the colors and only
asks for confirmation.

**Headset (12:45, `/partida/`):** moves were recognized well. Requested: a fixed board with a single
calibration, reading that does not freeze when the head moves, an arrow on the real board, panels at
table height and a history.

## Phase 3: fixed board, arrow and history

- **Panels** ([PR 9](https://github.com/zeuszcaio/xadrez-quest/pull/9), `/etapa1/`, V1.3, 12:56):
  lower, draggable, with their place remembered. Tested only in the emulator.
- **One-time calibration** with a WebXR anchor and the head pose
  ([PR 10](https://github.com/zeuszcaio/xadrez-quest/pull/10)).
- **History**, undo and resume ([PR 11](https://github.com/zeuszcaio/xadrez-quest/pull/11)).
- **Reading while moving** and squares covered by the hand
  ([PR 12](https://github.com/zeuszcaio/xadrez-quest/pull/12) and
  [13](https://github.com/zeuszcaio/xadrez-quest/pull/13)).
- **Arrow** on the real board ([PR 14](https://github.com/zeuszcaio/xadrez-quest/pull/14), which went
  in with the previous ones through [PR 15](https://github.com/zeuszcaio/xadrez-quest/pull/15)).

The first combined build read less than the version already tested (54 of 56 moves): the app saw a
hand where there was none and mistook a queenside castle for a rook move. Publication was held until
the fix. The version went out at 13:40 at `/treinador/` (V1.4).

**Headset (`/treinador/`), three problems:**

1. When the opponent replied quickly, two moves arrived together, the app lost the position and the
   hint disappeared.
2. Many moves were not understood.
3. The board outline in AR moved out of place when the view was tilted.

**The simulation had approved that version.** It did not reproduce a board calibrated out of place.
After the test, a scenario with that offset was added to the test set.

## Fixes after the test

[PR 16](https://github.com/zeuszcaio/xadrez-quest/pull/16) and
[PR 17](https://github.com/zeuszcaio/xadrez-quest/pull/17), at `/treinador-teste/`: V1.5 (14:36) and
V1.6 (14:44).

- **Outline.** Likely cause (not confirmed on the headset): corners marked slightly off the plane of
  the board. Now the image counts for more than the pose-based prediction, a small ball shows where
  you touch, and there are buttons to raise and lower the outline.
- **Fast moves.** Sequences of 2 or 3 moves, a "perdi a sequência" (lost track) notice and "Continuar
  daqui" (continue from here), without recalibrating.

**Simulated, not yet tested on the headset:**

| Measure, with the board calibrated out of place | Before | After |
|---|---|---|
| Moves read | 0 of 8 | 8 of 8 |
| Time with the outline more than 0.3 square off | 92% | 33% |

From move to confirmation: from 3.3 s to 2.4 s. With slow reading (940 ms), there are still errors
when there is a queenside castle with a hand in the way.

## New items: side, beeps, engine and hand

Requested at 16:17, published at `/treinador-teste/` at 16:51 (V1.7)
([PR 23](https://github.com/zeuszcaio/xadrez-quest/pull/23), with
[18](https://github.com/zeuszcaio/xadrez-quest/pull/18),
[19](https://github.com/zeuszcaio/xadrez-quest/pull/19),
[21](https://github.com/zeuszcaio/xadrez-quest/pull/21) and
[22](https://github.com/zeuszcaio/xadrez-quest/pull/22)). `/treinador/` did not change.
The next headset test was about the viewing angle (below); these items have no confirmed result yet.

- Hints only for the chosen side, with the engine stopped on the opponent's turn.
- Different beeps for a confirmed move and a lost sequence, which can be turned off.
- FEN on the panel; engine time and depth in the report.
- Engine thinking time from 0.8 s to 1.5 s.
- Hand as a priority: the image shows which squares the hand passed over, and the move still has to
  fit the rules. All 64 squares are still checked.

**Why the engine seemed weak:** no defect was found. It runs with no level limit, the FEN carries the
turn, castling and en passant, and hints from an old position are discarded. The likely cause, **not
confirmed**, is that the app's position differs from the real board (a move read wrong or the turn
swapped). Depth on the headset has not been measured yet.

**Left out:** following the player's own hand with WebXR hand tracking. Detection from the image
covers any hand passing over.

**Simulated:**

- From the hand leaving to the move being registered: about 0.8 s with the hand as a guide and 0.93 s
  without (2 rounds of 8 moves, drawn hand, no wrong move in either case).
- Engine depth of 20 to 23 with 1.5 s, on a computer.
- 98 tests pass.

## Simulated move test set

4 games, 56 moves (captures, castling, en passant, promotion), going through the real vision, model
and chess modules. The scripts for this set are not in the repository yet.

| Version | Still camera | Moving camera | Wrong moves |
|---|---|---|---|
| `/partida/` | 56 | 49 | 0 |
| `/treinador/` | 56 | 51 | 0 |
| `main` with PRs 25 and 26 | 56 | 52 | 0 |
| The same, with pale white pieces | 54 | 52 | 0 |

It does not test a hand over the board, motion blur, the page or AR.

## Reading from an angle

**Headset (18:13, `/treinador-teste/`):** when not looking from the front the app made mistakes,
mostly with white pieces on light squares. Requested goal: at least 20° to each side of the
calibration position (30° if it does not cost much), also looking from higher or lower, without
getting worse from the front.

**Cause.** The color error did not repeat with a correct outline: almost none up to 30° to the sides
(up to 0.4 wrong square per reading in simulation) and none on the real photos at 32°. Seen from the
side, the outline found in the image slipped by one rank onto the board's border, and the squares were
read in the wrong place. It is the most likely cause of what was seen on the headset, **not yet
confirmed** there.

- [PR 24](https://github.com/zeuszcaio/xadrez-quest/pull/24), published at 18:31 (V1.8): viewing angle
  in the report and a **"Salvar diagnóstico"** (save diagnostics) button (board crop, outline and the
  64 readings; nothing is sent automatically). No diagnostics from the headset have been analyzed yet.
- [PR 26](https://github.com/zeuszcaio/xadrez-quest/pull/26), published at 19:35 (V1.9): each outer
  rank must have unambiguous squares, which stops the outline from slipping onto the border.
- [PR 25](https://github.com/zeuszcaio/xadrez-quest/pull/25), published at 19:47 (V2.0): color reading
  retrained for a crooked outline, a lower view and pale white pieces. The first attempt was rejected
  in review for getting worse with pale white (42 of 56 moves, against 51).

**Simulated, calibrating only from the front, wrong squares per reading:**

| View | Result |
|---|---|
| 10°, 20° and 30° to one side, PR 26 only | from 6.6, 4.0 and 2.1 to 0.1 or less |
| 30° lower, PR 25 only | from about 7 to 3 |

**Limit with everything together (simulated):** 30° to each side; 10° lower works well; 20° lower
gets about 0.8 wrong; 30° lower fails; 30° higher, with glare, gets up to 2.9 wrong. The 20° goal for
looking lower is not fully met yet. 104 tests pass.

## Invalid-move warning

[PR 28](https://github.com/zeuszcaio/xadrez-quest/pull/28), published on 2026-12-27 (V2.1): a piece that
leaves a square and appears on another with no legal move now shows **"Lance inválido"** (invalid move)
instead of "Perdi a sequência", with red squares on the panel, a red arrow in AR and three beeps. It goes
away when the piece goes back or a valid move is played. **Tested in simulation; not on the headset.**

## Not yet tested or pending

- Arrow on the right square on the headset, including after standing up and coming back.
- Outline fixes, fast moves and new items on the headset.
- Reading from an angle on the headset, after PRs 25 and 26.
- Hand detection with a real hand.
- Airplane mode on the headset (assumed to work for now; to be checked in phase 4).
- Headset heating.
- Printed markers.
- Other lighting, another board and other pieces.
- A fingertip over 1 or 2 squares is not recognized as a hand.
- The offline cache in `src/pwa/` and the licenses page are not connected to the page yet (see
  [offline.md](offline.md)).

## Other decisions

- **Public repository**, to publish for free on GitHub Pages, approved by the author beforehand.
- **GPL-3.0**, because the project distributes Stockfish (see [licencas.md](licencas.md)).
- **Our own synthetic data.** ChessReD forbids commercial use and was not used in training.
- **Each stage in a new folder**, so there is always a previous working version.
- **Separate modules with agreed [interfaces](interfaces.md)** and review before each merge.
