# Vision: where the board is

`worker.js` receives `frame` and `boardPrior` and replies with `boardCorners` (with `oriented`, `stable`, `residualPx` and `occluded`) and `frameDone`, following interfaces v5.

```js
const vision = new Worker('src/vision/worker.js', { type: 'module' });
```

## How it works
1. **Finds it by itself** (`finder.js`): detects the square crossings over the whole image, builds the grid and picks the 8x8 fit.
2. **Tracks** (`lines.js`): frame by frame, follows the 49 inner crossings.
3. **Orientation:** the first result comes with `oriented: false` and corners clockwise. The `setWhiteSide` command says where white is. a8 must be a light square; a side 90° off is ignored.
4. **`stable` and `occluded`** (`stability.js`): `stable: false` only on a truly blurred frame (blur above 0.45 square), with much lower contrast or with more than 40 squares covered. A moving head alone does not drop it. A hand or arm in the way comes out as `stable: true` with the squares in `occluded`; whoever reads the pieces must ignore those squares.
5. **Predicted position** (`boardPrior`, from Camera/AR, before the `frame` with the same `frameId`): looks for the lines near the prediction and returns `source: "lines"` with `residualPx` (mean distance between predicted and found), or `source: "pose"` with the predicted corners if it finds none. With a prediction, white's side is not asked again; only `recalibrate` clears it.
6. **Printed markers** (`markers.js`): optional. With them there is no need to tap white's side. 60 mm black square; the current phase 1 sheet (32 mm) fails when the head turns.

`setCorners` (a8, h8, h1, a1) still works as plan B. After calibrating with markers, the Worker returns `{type:'layout'}`, which the page can store and send again.

## Hand as a guide
`boardCorners.hand = { state: 'none' | 'over' | 'left', squares }`. It compares each square, already aligned to the board, with the previous frame: 3 or more neighboring squares changing is a hand. `over` while it is above the board; `left` is sent once, at the first calm moment, with the squares it passed over and those that ended up different. It is only a priority: the reader checks all 64.

Measured on the 9 real photos with a **drawn** hand (a flat tone) and deliberately shaky alignment: the hand was seen and its exit reported in 9 of 9; false alarms over 180 frames without a hand: 0 with errors of 0.03, 0.07 and 0.12 square. Cost: about 3 ms per frame on a computer. The tip of the hand may be left out by one square. Not tested with a real hand.

## Viewed from an angle
Calibrated from the front, in simulation (507 frames, `revisao/regressao/angulos.py`, a single isolated frame), the outline slipped by one rank onto the board's border at 10–30° to one side (up to 19.5 wrong squares per frame). With the fix: up to 0.4 wrong square per frame at ±30° to the sides, three lighting conditions. Looking 20° lower than in calibration there are still 1 to 1.6 wrong squares per frame, and at 30° lower the reading fails.

## Measurements
None of this was tested running on the headset. Times are from a computer; on the Quest they should be several times longer.

- **9 real Quest 3S photos** (no markers, green and cream board, initial position): corners found automatically in 9 of 9, within 0.05 square of a fit from hand-marked corners. They are the same photos used to tune the code, so they do not measure how it does on new photos, other lighting or another board. The photos are not in the repository.
- **Simulated hand and arm over the 9 photos**, still head: all remain `stable`, with 8 to 12 squares in `occluded`; without the hand, no square is reported as covered.
- **Prediction offset by 0.3 to 2.3 squares on the 9 photos** (54 cases): the right board was found in all.
- **Simulation with movement** (`node sim/compare.js`): correct (worst corner under 0.2 square) on 100% of frames with a 30°/s peak, 96% at 90°/s (the rest unanswered) and 8% at 180°/s (4% wrong, the rest unanswered). Frame-by-frame reading with markers only finds nothing at 90°/s because of blur.

## Known limits
- The automatic search needs the whole board in the image and light and dark squares with good contrast. With many pieces in mid-game there are fewer crossings; if it loses the board, it keeps white's side when the board reappears in the same place.
- Only patches of 3 or more neighboring squares count as covered: a fingertip over 1 or 2 squares gets through; whoever checks the legal move must reject it.
- Copy of js-aruco2 (MIT) in `vendor/`, converted to an ES module.

## Tests
`node --test src/vision/test/*.test.js`
