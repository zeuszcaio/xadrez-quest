// Frame -> BoardCorners (interfaces v5). Markers first; without them, tracks the lines.
import { createMarkerLocator } from './markers.js';
import { createLineTracker, edgeScore, MIN_EDGE } from './lines.js';
import { fitH, BOARD_CORNERS } from './homography.js';
import { findBoard } from './finder.js';
import { createQuality, createHandWatch } from './stability.js';
import { toGray } from './image.js';

const HISTORY = 90; // frames whose corners may still be referred to by setWhiteSide

/** Rotates the corners to a8, h8, h1, a1, knowing side `k` is white's (h1 -> a1). */
export function orientByWhiteSide(corners, k) {
  return [2, 3, 0, 1].map((i) => corners[(k + i) % 4]);
}

// Largest distance between corresponding corners, in squares.
function apart(a, b) {
  const side = Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) / 8;
  return Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]))) / side;
}

const LOST = 4;   // frames without tracking before searching the whole image again
const SEARCH_AFTER = 2; // with a prediction, consecutive failures before searching the whole image

export function createBoardLocator(options = {}) {
  const markers = createMarkerLocator(options);
  let tracker = createLineTracker();
  const history = new Map();
  const quality = createQuality();
  const watch = createHandWatch();
  let prior = null, calibratedByPrior = false;
  let pending = null, last = null, oriented = false, turn = null;

  function reset() {
    tracker = createLineTracker();
    history.clear();
    quality.reset();
    watch.reset();
    prior = null;
    calibratedByPrior = false;
    pending = last = turn = null;
    oriented = false;
  }

  // Searches the whole image. If the board is where it was, keeps white's side.
  function search(gray) {
    const found = findBoard(gray);
    if (!found) return null;
    let corners = found, known = false;
    if (last && oriented) {
      const options = [0, 2].map((k) => [0, 1, 2, 3].map((i) => found[(i + k) % 4]));
      const same = options.find((c) => apart(c, last) < 1);
      if (same) { corners = same; known = true; }
    }
    tracker = createLineTracker();
    tracker.init(gray, corners);
    oriented = known;
    return corners;
  }

  const sideOf = (c) => Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 8;

  // With the position predicted from the head pose. The image rules: the prediction may be off
  // by whole squares, so it only suggests where to look and never confirms a fit by itself.
  function refine(gray, predicted) {
    const turned = (c) => [2, 3, 0, 1].map((i) => c[i]);
    // Tracking: follows what was already checked in the image. If it disagrees with the prediction, check the edges.
    if (tracker.active && tracker.misses < LOST) {
      const found = tracker.track(gray);
      if (found) {
        if (apart(found.corners, predicted) < 0.5) return found;
        if (edgeScore(gray, found.h) >= MIN_EDGE) {
          // calibration redone with the other white side: the corners rotate along
          if (apart(turned(found.corners), predicted) >= 0.5) return found;
          tracker.init(gray, turned(found.corners));
          return { corners: turned(found.corners), confidence: found.confidence };
        }
        tracker = createLineTracker();
      }
    }
    // Near the prediction: a shifted fit (even diagonally) only passes if the edges check out.
    const fromPrior = createLineTracker();
    fromPrior.init(gray, predicted);
    const near = fromPrior.track(gray);
    if (near && edgeScore(gray, near.h) >= MIN_EDGE) { tracker = fromPrior; return near; }
    // On the whole frame, as without a prediction.
    if (tracker.active && tracker.misses < SEARCH_AFTER) return null;
    const board = findBoard(gray);
    if (!board) return null;
    // Of the two possible turns, the one closest to the last seen; without it, to the prediction.
    const options = [board, turned(board)];
    const seen = last && options.find((c) => apart(c, last) < 1);
    const corners = seen || options.reduce((a, b) => (apart(b, predicted) < apart(a, predicted) ? b : a));
    tracker = createLineTracker();
    tracker.init(gray, corners);
    return { corners, confidence: 0.6 };
  }

  return {
    markers,
    /** name: setCorners | setWhiteSide | recalibrate (the other commands belong to other modules). */
    command(cmd) {
      if (cmd.name === 'setCorners') pending = cmd.corners;
      else if (cmd.name === 'setWhiteSide' && !calibratedByPrior) {
        if (history.has(cmd.frameId)) turn = { frameId: cmd.frameId, edge: cmd.whiteEdge };
      } else if (cmd.name === 'recalibrate' && cmd.target !== 'ar') {
        markers.reset();
        reset();
      }
    },
    /** BoardPrior from interfaces v5: applies to the frame with the same frameId. */
    setPrior(message) { prior = message; },
    locate(frameId, t, imageData) {
      const predicted = prior?.frameId === frameId ? prior : null;
      const out = (corners, confidence, source, residualPx = null) => {
        if (corners) {
          history.set(frameId, corners);
          if (history.size > HISTORY) history.delete(history.keys().next().value);
        }
        // The prediction alone, without seeing the lines, is not a reading: the Model would read shifted squares.
        const seen = corners && source !== 'pose';
        if (seen) last = corners;
        const h = seen && fitH(BOARD_CORNERS, corners);
        const { stable, occluded } = h ? quality.update(gray, h, sideOf(corners)) : { stable: false, occluded: [] };
        const hand = stable ? watch.update(gray, h, occluded) : watch.hold();
        return { type: 'boardCorners', frameId, t, corners, oriented: !!corners && oriented, stable, confidence, source, residualPx, occluded, hand };
      };
      const gray = toGray(imageData);
      if (predicted) {
        calibratedByPrior = oriented = true;
        pending = turn = null;
        const found = refine(gray, predicted.corners);
        if (!found) return out(predicted.corners, 0.2, 'pose');
        const residual = found.corners.reduce((sum, p, i) => sum + Math.hypot(p[0] - predicted.corners[i][0], p[1] - predicted.corners[i][1]), 0) / 4;
        return out(found.corners, found.confidence * 0.9, 'lines', residual);
      }
      if (pending) {
        const corners = pending;
        pending = turn = null;
        markers.learnLayout(imageData, corners);
        tracker.init(gray, corners);
        oriented = true;
        return out(corners, 1, 'manual');
      }
      // White's side applies to the corners being tracked.
      if (turn && last) {
        // The side was given on an earlier frame: find the same corner in the current ones.
        const target = orientByWhiteSide(history.get(turn.frameId) ?? last, turn.edge);
        const options = [0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((i) => last[(i + k) % 4]));
        const chosen = options.reduce((a, b) => (apart(b, target) < apart(a, target) ? b : a));
        turn = null;
        // a8 must be a light square; a side 90° off is ignored.
        if (edgeScore(gray, fitH(BOARD_CORNERS, chosen)) >= 0.5) {
          last = chosen;
          tracker.init(gray, chosen);
          oriented = true;
        }
      }
      const m = markers.locate(imageData, gray);
      const trusted = m && markers.calibrated;
      if (trusted && m.markers >= 3) {
        tracker.init(gray, m.corners);
        oriented = true;
        return out(m.corners, m.confidence, 'markers');
      }
      const l = tracker.track(gray);
      if (l && !(trusted && apart(l.corners, m.corners) > 0.5)) return out(l.corners, l.confidence * 0.9, 'lines');
      // 2 markers alone may be off by more than one square: they only count if the grid confirms.
      if (trusted) {
        const check = createLineTracker();
        check.init(gray, m.corners);
        const c = check.track(gray);
        if (c && apart(c.corners, m.corners) <= 0.5) {
          tracker = check;
          oriented = true;
          return out(c.corners, c.confidence * 0.9, 'markers');
        }
      }
      if (!tracker.active || tracker.misses >= LOST) {
        const found = search(gray);
        if (found) return out(found, 0.6, 'lines');
      }
      // Before calibration the marker layout is a guess: it comes out with low confidence.
      if (m && !markers.calibrated) { oriented = true; return out(m.corners, m.confidence, 'markers'); }
      // Lost: do not guess, return null.
      return out(null, 0, 'markers');
    },
  };
}
