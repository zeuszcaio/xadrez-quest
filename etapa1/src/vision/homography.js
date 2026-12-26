// Homografia 3x3 (vetor de 9, por linhas) por mínimos quadrados normalizados.

export function applyH(h, [x, y]) {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

function mul(a, b) {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

function normalizer(pts) {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  const d = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / n || 1;
  const k = Math.SQRT2 / d;
  return { T: [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1], inv: [1 / k, 0, cx, 0, 1 / k, cy, 0, 0, 1] };
}

function solve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-10) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/** Homografia que leva src[i] em dst[i] (4 pontos ou mais). null se degenerada. */
export function fitH(src, dst) {
  if (src.length < 4) return null;
  const ns = normalizer(src);
  const nd = normalizer(dst);
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const [x, y] = applyH(ns.T, src[i]);
    const [u, v] = applyH(nd.T, dst[i]);
    for (const [row, val] of [
      [[x, y, 1, 0, 0, 0, -u * x, -u * y], u],
      [[0, 0, 0, x, y, 1, -v * x, -v * y], v],
    ]) {
      for (let r = 0; r < 8; r++) {
        Atb[r] += row[r] * val;
        for (let c = 0; c < 8; c++) AtA[r][c] += row[r] * row[c];
      }
    }
  }
  const h = solve(AtA, Atb);
  return h && mul(nd.inv, mul([...h, 1], ns.T));
}

/** Homografia robusta: descarta pontos fora de `tol` pixels. */
export function ransacH(src, dst, tol, iterations = 150, random = Math.random) {
  let best = [];
  for (let it = 0; it < iterations; it++) {
    const idx = new Set();
    while (idx.size < 4) idx.add((random() * src.length) | 0);
    const h = fitH([...idx].map((i) => src[i]), [...idx].map((i) => dst[i]));
    if (!h) continue;
    const inl = [];
    for (let i = 0; i < src.length; i++) {
      const p = applyH(h, src[i]);
      if (Math.hypot(p[0] - dst[i][0], p[1] - dst[i][1]) < tol) inl.push(i);
    }
    if (inl.length > best.length) best = inl;
  }
  if (best.length < 4) return null;
  const h = fitH(best.map((i) => src[i]), best.map((i) => dst[i]));
  return h && { h, inliers: best };
}

/** Cantos do tabuleiro em unidades de casa, na ordem a8, h8, h1, a1. */
export const BOARD_CORNERS = [[0, 0], [8, 0], [8, 8], [0, 8]];
