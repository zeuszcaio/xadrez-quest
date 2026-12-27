// What is worth reading in a frame (interfaces v5): only what is truly blurred or almost all
// covered is discarded. A moving head alone does not discard.
import { applyH } from './homography.js';
import { sample } from './image.js';

const CHANGE = 22; // gray levels a square changes when something passes over it
const BLOB = 3;    // hidden neighboring squares that already mean a hand, not a piece
const SETTLE = 5;  // readings until a lone hidden square becomes its normal state

/** Gray around the center (where the piece is) and at the four corners (where the board shows). */
export function readCells(gray, h) {
  const cells = [];
  for (let c = 0; c < 64; c++) {
    const i = c % 8, j = c >> 3;
    let center = 0;
    for (const u of [0.25, 0.5, 0.75]) for (const v of [0.25, 0.5, 0.75]) center += sample(gray, ...applyH(h, [i + u, j + v])) / 9;
    const corners = [[0.11, 0.11], [0.89, 0.11], [0.11, 0.89], [0.89, 0.89]]
      .map(([u, v]) => sample(gray, ...applyH(h, [i + u, j + v])));
    const [x, y] = applyH(h, [i + 0.5, j + 0.5]);
    const outside = x < 0 || y < 0 || x > gray.width - 1 || y > gray.height - 1;
    cells.push({ i, j, light: (i + j) % 2 === 0, center, corners, outside });
  }
  const mid = (c) => c.corners.slice().sort((a, b) => a - b).slice(1, 3).reduce((s, v) => s + v / 2, 0);
  const median = (light) => cells.filter((c) => c.light === light).map(mid).sort((a, b) => a - b)[16];
  const light = median(true), dark = median(false);
  const threshold = (light + dark) / 2, margin = 0.15 * (light - dark);
  for (const c of cells) {
    c.seen = c.corners.filter((v) => (c.light ? v > threshold + margin : v < threshold - margin)).length;
  }
  return { cells, contrast: light - dark };
}

/**
 * Covered squares (indices 0 = a8): the background is not seen in at least 3 corners and, when there
 * is a reference, the square changed. A still or just-moved piece leaves the corners visible.
 */
export function occludedCells({ cells }, reference, suspects = []) {
  let changed = () => true;
  if (reference) {
    const diff = cells.map((c, k) => c.center - reference[k]);
    // light and dark ones change differently with exposure: each color with its own correction
    const exposure = [true, false].map((light) => diff.filter((d, k) => cells[k].light === light).sort((a, b) => a - b)[16]);
    changed = (k) => Math.abs(diff[k] - exposure[cells[k].light ? 0 : 1]) >= CHANGE;
  }
  const hidden = cells.map((c, k) => c.seen <= 1 && changed(k));
  const around = (k) => [k - 8, k + 8, k % 8 ? k - 1 : -1, k % 8 < 7 ? k + 1 : -1].filter((n) => n >= 0 && n < 64);
  // A tall piece hides the corners of one or two lone squares; hand and arm form a patch.
  // diagonal neighbors count too: a gray hand hides only the squares of one color
  const near = (k) => cells.map((c, n) => n).filter((n) => n !== k && Math.abs((n % 8) - (k % 8)) <= 1 && Math.abs((n >> 3) - (k >> 3)) <= 1);
  const size = (start, seen) => { seen.add(start); for (const n of near(start)) if (hidden[n] && !seen.has(n)) size(n, seen); return seen.size; };
  suspects.push(...cells.map((c, k) => k).filter((k) => hidden[k]));
  const blob = hidden.map((h, k) => h && size(k, new Set()) >= BLOB);
  if (!reference) return cells.map((c, k) => k).filter((k) => blob[k]);
  // the edge of the hand covers squares only partly: neighbors that also changed go along
  return cells.map((c, k) => k).filter((k) => blob[k] || (changed(k) && cells[k].seen <= 2
    && around(k).some((n) => blob[n])));
}

export const squareName = (k) => 'abcdefgh'[k % 8] + (8 - (k >> 3));

/**
 * Width, in pixels, of the transition between a light and a dark square, in the worst direction
 * (motion blur only widens the edges it crosses).
 */
export function blurWidth(gray, h, contrast) {
  const width = (flip) => {
    const steps = [];
    for (let j = 0; j < 8; j++) for (let i = 1; i < 8; i++) {
      const [a, b] = [[i - 0.4, j + 0.15], [i + 0.4, j + 0.15]].map(([u, v]) => applyH(h, flip ? [v, u] : [u, v]));
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(4, Math.round(length));
      let best = 0, prev = sample(gray, ...a);
      for (let k = 1; k <= n; k++) {
        const v = sample(gray, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
        best = Math.max(best, Math.abs(v - prev) / (length / n));
        prev = v;
      }
      steps.push(best);
    }
    steps.sort((x, y) => x - y);
    // top third: ignores edges hidden by pieces
    return contrast / Math.max(1e-3, steps[Math.floor(steps.length * 0.65)]);
  };
  return Math.max(width(false), width(true));
}

const BLUR = 0.45;      // an edge wider than this (in squares) is real blur: the Model reads well up to half a square
const FADE = 0.55;      // contrast below this fraction of normal: strong blur
const COVERED = 40;     // squares covered above this: nothing left to read

/** Evaluates each aligned frame: covered squares and whether it is worth reading. */
export function createQuality() {
  let reference = null, contrast = 0;
  const age = new Array(64).fill(0); // consecutive readings in which the square looks hidden

  return {
    reset() { reference = null; contrast = 0; age.fill(0); },
    update(gray, h, side) {
      const read = readCells(gray, h);
      const suspects = [];
      const found = occludedCells(read, reference, suspects);
      // a square outside the image cannot be read either
      const occluded = read.cells.map((c, k) => k).filter((k) => read.cells[k].outside || found.includes(k));
      // the light changes: the "normal" contrast gives way slowly
      contrast = Math.max(read.contrast, contrast * 0.97);
      const sharp = read.contrast >= Math.max(15, FADE * contrast)
        && blurWidth(gray, h, read.contrast) <= BLUR * side;
      const stable = sharp && occluded.length <= COVERED;
      // each visible square renews its reference: a square stuck as covered does not age the others
      if (stable && (reference || !occluded.length)) {
        // a lone hidden square only becomes a reference if it persists: so a hand arriving gradually is not absorbed
        reference = read.cells.map((c, k) => {
          age[k] = suspects.includes(k) ? age[k] + 1 : 0;
          return occluded.includes(k) || (reference && age[k] && age[k] < SETTLE) ? reference[k] : c.center;
        });
      }
      return { stable, occluded: occluded.map(squareName) };
    },
  };
}

const MOVED = 22;  // gray levels a sample changes when something moves there
const PART = 0.2;  // fraction of the square's samples that must have changed
const SLACK = 0.09; // squares: slack for alignment error
const QUIET = 2;   // consecutive calm readings to say the hand left

/**
 * 25 gray samples per square, already on the board plane (head movement changes almost nothing),
 * each with the range of tones around it, so a slightly crooked alignment does not count.
 */
function signature(gray, h) {
  return Array.from({ length: 64 }, (_, k) => Array.from({ length: 25 }, (_, n) => {
    const u = (k % 8) + 0.16 + 0.17 * (n % 5), v = (k >> 3) + 0.16 + 0.17 * (n / 5 | 0);
    const around = [[0, 0], [-SLACK, -SLACK], [SLACK, -SLACK], [-SLACK, SLACK], [SLACK, SLACK]]
      .map(([du, dv]) => sample(gray, ...applyH(h, [u + du, v + dv])));
    return [around[0], Math.min(...around), Math.max(...around)];
  }));
}

/** Squares that changed between two signatures, discounting exposure (per square color). */
function changedCells(a, b) {
  const light = (k) => ((k % 8) + (k >> 3)) % 2 === 0;
  const means = a.map((cell, k) => cell.reduce((s, v, n) => s + v[0] - b[k][n][0], 0) / cell.length);
  const exposure = [true, false].map((l) => means.filter((_, k) => light(k) === l).sort((x, y) => x - y)[16]);
  return a.map((cell, k) => {
    const e = exposure[light(k) ? 0 : 1];
    const out = cell.filter(([v], n) => v - e > b[k][n][2] + MOVED || v - e < b[k][n][1] - MOVED).length;
    return out >= PART * cell.length;
  });
}

/** Only patches of BLOB neighboring squares or more: hand and arm, not a lone piece. */
function blobs(flags) {
  const out = new Set(), seen = new Set();
  for (let k = 0; k < 64; k++) {
    if (!flags[k] || seen.has(k)) continue;
    const blob = [k];
    seen.add(k);
    for (const c of blob) for (let n = 0; n < 64; n++) {
      if (flags[n] && !seen.has(n) && Math.abs((n % 8) - (c % 8)) <= 1 && Math.abs((n >> 3) - (c >> 3)) <= 1) { seen.add(n); blob.push(n); }
    }
    if (blob.length >= BLOB) for (const c of blob) out.add(c);
  }
  return out;
}

/**
 * Where the hand passed. `update` returns {state: 'none'|'over'|'left', squares}: `left` is sent
 * once, at the first calm moment, with the squares it passed over and those that ended up different.
 */
export function createHandWatch() {
  let previous = null, calm = null, quiet = 0;
  const touched = new Set();
  const report = (state) => ({ state, squares: [...touched].sort((a, b) => a - b).map(squareName) });

  return {
    reset() { previous = calm = null; quiet = 0; touched.clear(); },
    /** A frame that cannot be compared (no board or blurred): keeps the state. */
    hold() { return report(touched.size ? 'over' : 'none'); },
    update(gray, h, occluded) {
      const now = signature(gray, h);
      const moving = previous ? changedCells(now, previous) : new Array(64).fill(false);
      previous = now;
      // a square outside the image is not a hand
      const inside = (k) => {
        const [x, y] = applyH(h, [(k % 8) + 0.5, (k >> 3) + 0.5]);
        return x >= 0 && y >= 0 && x <= gray.width - 1 && y <= gray.height - 1;
      };
      const hand = blobs(moving.map((m, k) => inside(k) && (m || occluded.includes(squareName(k)))));
      if (hand.size) {
        quiet = 0;
        for (const k of hand) touched.add(k);
        return report('over');
      }
      if (!touched.size) { calm = now; return report('none'); }
      if (++quiet < QUIET) return report('over');
      if (calm) changedCells(now, calm).forEach((c, k) => { if (c) touched.add(k); });
      calm = now;
      const left = report('left');
      touched.clear();
      return left;
    },
  };
}
