// Color reading without the model (interfaces v4.1): learns, from a known position and the current
// light, what a light square, dark square, white piece and black piece look like; then classifies
// each square by the proportion of these four pixel types at its center.
// Color indices: 0 empty, 1 white, 2 black.
import { homography, project } from './geometry.js';

const RADIUS = 0.32; // disc sampled at the square center, in squares
const GRID = 15;
const FLOOR = 4e-4; // minimum variance added to the covariance
const FAR = -2; // below this the pixel does not look like an empty square

const OFFSETS = [];
for (let j = 0; j < GRID; j++) {
  for (let i = 0; i < GRID; i++) {
    const u = (i + 0.5) / GRID - 0.5;
    const v = (j + 0.5) / GRID - 0.5;
    if (u * u + v * v <= 0.25) OFFSETS.push([u * 2 * RADIUS, v * 2 * RADIUS]);
  }
}

export const isDark = (s) => ((s % 8) + Math.floor(s / 8)) % 2 === 1;

/** 64 lists of pixels [light, r-g, g-b], in 0..1. */
export function samplePixels(rgba, width, height, corners) {
  const H = homography(corners);
  const P = H.map((row) => [row[0], row[1], 0, row[2]]);
  return Array.from({ length: 64 }, (_, s) => OFFSETS.map(([du, dv]) => {
    const [px, py] = project(P, (s % 8) + 0.5 + du, Math.floor(s / 8) + 0.5 + dv);
    const x = Math.min(Math.max(Math.round(px), 0), width - 1);
    const y = Math.min(Math.max(Math.round(py), 0), height - 1);
    const at = (y * width + x) * 4;
    const [r, g, b] = [rgba[at], rgba[at + 1], rgba[at + 2]];
    return [(r + g + b) / 3 / 255, (r - g) / 255, (g - b) / 255];
  }));
}

// 3D Gaussian: mean, inverse covariance and log of the determinant.
function fit(pixels) {
  const n = pixels.length;
  const mean = [0, 1, 2].map((k) => pixels.reduce((a, p) => a + p[k], 0) / n);
  const c = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (
    pixels.reduce((a, p) => a + (p[i] - mean[i]) * (p[j] - mean[j]), 0) / Math.max(n - 1, 1)
    + (i === j ? FLOOR : 0)
  )));
  const cof = (i, j) => c[(i + 1) % 3][(j + 1) % 3] * c[(i + 2) % 3][(j + 2) % 3]
    - c[(i + 1) % 3][(j + 2) % 3] * c[(i + 2) % 3][(j + 1) % 3];
  const det = c[0][0] * cof(0, 0) + c[0][1] * cof(0, 1) + c[0][2] * cof(0, 2);
  const inverse = [0, 1, 2].map((i) => [0, 1, 2].map((j) => cof(j, i) / det));
  return { mean, inverse, logDet: Math.log(det) };
}

function likelihood(p, m) {
  const d = [p[0] - m.mean[0], p[1] - m.mean[1], p[2] - m.mean[2]];
  let q = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) q += d[i] * m.inverse[i][j] * d[j];
  return -0.5 * q - 0.5 * m.logDet;
}

// Fraction of the square's pixels that look like each of the 4 types.
function features(pixels, models) {
  const count = [0, 0, 0, 0];
  for (const p of pixels) {
    let best = 0;
    let value = -Infinity;
    models.forEach((m, k) => {
      const l = likelihood(p, m);
      if (l > value) { value = l; best = k; }
    });
    count[best]++;
  }
  return count.map((c) => c / pixels.length);
}

/**
 * @param {number[][][][]} frames samples (samplePixels) of one or more frames
 * @param {number[]} colors 64 known color indices
 * @returns calibration, or null if white cannot be told from black
 */
export function calibrate(frames, colors) {
  const pick = (test) => frames.flatMap((f) => f.filter((_, s) => test(s)).flat());
  const models = [];
  for (const dark of [false, true]) {
    const empty = pick((s) => colors[s] === 0 && isDark(s) === dark);
    if (!empty.length) return null;
    models.push(fit(empty));
  }
  for (const color of [1, 2]) {
    const all = pick((s) => colors[s] === color);
    const piece = all.filter((p) => Math.max(likelihood(p, models[0]), likelihood(p, models[1])) < FAR);
    if (piece.length < 20) return null;
    models.push(fit(piece));
  }
  if (models[2].mean[0] <= models[3].mean[0]) return null; // "white" darker than "black"

  const all = frames.map((f) => f.map((pixels) => features(pixels, models)));
  const mean = (test) => {
    const rows = all.flatMap((f) => f.filter((_, s) => test(s)));
    return rows.length ? [0, 1, 2, 3].map((k) => rows.reduce((a, r) => a + r[k], 0) / rows.length) : null;
  };
  const centroids = [false, true].map((dark) => [0, 1, 2].map((color) => (
    mean((s) => colors[s] === color && isDark(s) === dark) ?? mean((s) => colors[s] === color)
  )));
  return { models, centroids };
}

/** @returns {Float32Array} probabilities [64, 3] */
export function predictColors(samples, { models, centroids }) {
  const out = new Float32Array(64 * 3);
  samples.forEach((pixels, s) => {
    const f = features(pixels, models);
    const scores = centroids[Number(isDark(s))].map((c) => Math.exp(
      -f.reduce((a, v, k) => a + (v - c[k]) ** 2, 0) / 0.05,
    ));
    const total = scores.reduce((a, b) => a + b) || 1;
    scores.forEach((v, c) => { out[s * 3 + c] = v / total; });
  });
  return out;
}
