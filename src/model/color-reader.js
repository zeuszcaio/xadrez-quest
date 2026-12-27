// State of game mode: calibrates on the known position and joins the calibration with the
// trained classifier. The classifier weighs more: alone, calibration errs a lot when the
// head changes place.
import { calibrate, predictColors, samplePixels } from './color.js';

const CALIBRATION_FRAMES = 3;
const MAX_WRONG_ON_CALIBRATION = 3;
const MAX_CHANGED = 8; // two moves; above this there is something in the way
const MAX_ATTEMPTS = 3; // without calibration after this, carry on with the classifier only
const OWN_WEIGHT = 0.4;
const MAX_HIDDEN_TO_CALIBRATE = 4;

export function fenColors(fen) {
  return [...fen.split(' ')[0].replaceAll('/', '')].flatMap((ch) => (
    /\d/.test(ch) ? Array(Number(ch)).fill(0) : [ch === ch.toUpperCase() ? 1 : 2]
  ));
}

const MIN_SIDE_MATCH = 64 - MAX_CHANGED; // equal squares in the best rotation
const MIN_SIDE_MARGIN = 6; // lead over the second best

/** Corners in a8, h8, h1, a1 if white is on side corners[k]..corners[k+1]. */
export const orientCorners = (corners, k) => [2, 3, 0, 1].map((i) => corners[(k + i) % 4]);

/** Reindexes 64 values read with orientCorners(c, 0) to orientCorners(c, k). */
export function rotateToEdge(values, k) {
  let out = values;
  for (let turn = 0; turn < k; turn++) {
    const from = out;
    out = from.map((_, s) => from[(s % 8) * 8 + (7 - Math.floor(s / 8))]);
  }
  return out;
}

const argmax3 = (p, s) => {
  let best = 0;
  for (let c = 1; c < 3; c++) if (p[s * 3 + c] > p[s * 3 + best]) best = c;
  return best;
};
// Covered squares (color -1) do not count as a difference.
const differences = (probs, colors) => colors.filter((c, s) => c >= 0 && argmax3(probs, s) !== c).length;
const mask = (colors, hidden) => colors.map((c, s) => (hidden.has(s) ? -1 : c));

export const squareIndex = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

/**
 * @param {object} [options]
 * @param {object|null} [options.saved] calibração de antes (mesma partida, página recarregada)
 * @param {object} [options.saved] earlier calibration (same game, page reloaded)
 */
export function createColorReader({ saved = null, save = () => {} } = {}) {
  let expected = null; // colors of the last confirmed position
  let calibration = saved;
  let hiddenWhileCalibrating = new Set();
  let pending = [];
  let attempts = 0;
  let ready = saved !== null;
  // Old calibration (or position back at the start): redo when a frame matches fully.
  let stale = ready;

  const restart = () => { pending = []; attempts = 0; hiddenWhileCalibrating = new Set(); };
  const calibrateNow = (colors) => {
    const next = calibrate(pending, mask(colors, hiddenWhileCalibrating));
    restart();
    return next;
  };

  return {
    position(message) {
      const start = message.history?.length === 0;
      // The initial position holds even before Chess confirms it (it may not have seen it yet).
      if (message.mode !== 'game' || (message.status !== 'confirmed' && !start)) return;
      expected = fenColors(message.fen);
      if (!start) return;
      // New game or first move undone (the piece may still be out of place):
      // keep the calibration until a frame fully matches the position.
      restart();
      stale = ready;
    },

    /** Stored calibration that arrived after the reader was created. */
    restore(previous) {
      if (calibration || !previous) return;
      calibration = previous;
      ready = true;
      stale = true;
    },

    /**
     * White's side on a frame without orientation.
     * @param {Float32Array} net probabilities [64, 3] read with orientCorners(corners, 0)
     * @returns {{whiteEdge: number, confidence: number}|null}
     */
    whiteSide(net) {
      if (!expected) return null;
      const colors = Array.from({ length: 64 }, (_, s) => argmax3(net, s));
      const scores = [0, 1, 2, 3].map((k) => rotateToEdge(colors, k).filter((c, s) => c === expected[s]).length);
      const [first, second] = [...scores].sort((a, b) => b - a);
      if (first < MIN_SIDE_MATCH || first - second < MIN_SIDE_MARGIN) return null;
      return { whiteEdge: scores.indexOf(first), confidence: Math.min((first - second) / 32, 1) };
    },

    get calibrated() { return ready; },

    /**
     * @param {Uint8ClampedArray} rgba
     * @param {Float32Array} net classifier probabilities [64, 3]
     * @param {string[]} [occluded] squares covered in this frame
     * @returns {Float32Array|null} null = discard (calibrating or board covered)
     */
    read(rgba, width, height, corners, net, occluded = []) {
      if (!expected) return null;
      const hidden = new Set(occluded.map(squareIndex));
      const known = mask(expected, hidden);
      const samples = samplePixels(rgba, width, height, corners);
      const collect = () => {
        pending.push(samples);
        hidden.forEach((i) => hiddenWhileCalibrating.add(i));
        return pending.length >= CALIBRATION_FRAMES;
      };
      if (stale && hidden.size <= MAX_HIDDEN_TO_CALIBRATE && differences(net, known) === 0 && collect()) {
        const next = calibrateNow(expected);
        if (next) {
          calibration = next;
          save(calibration);
        }
        stale = false;
      }
      if (!ready) {
        // Only a frame where the classifier agrees, overall, with the known position gets in.
        if (hidden.size > MAX_HIDDEN_TO_CALIBRATE || differences(net, known) > MAX_CHANGED) return null;
        if (!collect()) return null;
        const tried = attempts + 1;
        const candidate = calibrateNow(expected);
        attempts = tried;
        if (candidate && differences(predictColors(samples, candidate), known) <= MAX_WRONG_ON_CALIBRATION) {
          calibration = candidate;
          save(calibration);
        }
        ready = calibration !== null || attempts >= MAX_ATTEMPTS;
        if (!ready) return null;
      }
      const own = calibration && predictColors(samples, calibration);
      const probs = own ? net.map((v, i) => v * (1 - OWN_WEIGHT) + own[i] * OWN_WEIGHT) : Float32Array.from(net);
      if (differences(probs, known) > MAX_CHANGED) return null;
      // Covered: pColor 0, and Chess keeps the last confirmed value.
      hidden.forEach((i) => probs.fill(0, i * 3, i * 3 + 3));
      return probs;
    },
  };
}
