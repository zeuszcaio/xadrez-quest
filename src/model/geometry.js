// Geometry of the crops. Mirror of ml/geometry.py: changed here, change there.
// Board: u in [0,8] from a to h, v in [0,8] from rank 8 to 1, height in squares.
// Image corners in the order a8, h8, h1, a1.

export const CROP_W = 64;
export const CROP_H = 96;
export const PIECE_HEIGHT = 1.9;
export const FOOTPRINT_INSET = 0.08;
const BOARD_CORNERS = [[0, 0], [8, 0], [8, 8], [0, 8]];

// n x n linear system by Gaussian elimination with partial pivoting.
function solve(a, b) {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-9) throw new Error('cantos degenerados');
    for (let r = c + 1; r < n; r++) {
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let j = r + 1; j < n; j++) s -= m[r][j] * x[j];
    x[r] = s / m[r][r];
  }
  return x;
}

export function homography(corners) {
  const a = [];
  const b = [];
  BOARD_CORNERS.forEach(([u, v], i) => {
    const [x, y] = corners[i];
    a.push([u, v, 1, 0, 0, 0, -x * u, -x * v]); b.push(x);
    a.push([0, 0, 0, u, v, 1, -y * u, -y * v]); b.push(y);
  });
  const h = [...solve(a, b), 1];
  return [h.slice(0, 3), h.slice(3, 6), h.slice(6, 9)];
}

// 3x4 matrix (u, v, height, 1) -> pixels, assuming the principal point at the center.
export function projection(corners, width, height) {
  const H = homography(corners);
  const cx = width / 2;
  const cy = height / 2;
  const G = [
    H[0].map((h, j) => h - cx * H[2][j]),
    H[1].map((h, j) => h - cy * H[2][j]),
    H[2],
  ];
  const [g1, g2, g3] = [0, 1, 2].map((j) => G.map((row) => row[j]));
  const a1 = g1[0] * g2[0] + g1[1] * g2[1];
  const b1 = g1[2] * g2[2];
  const a2 = g1[0] ** 2 + g1[1] ** 2 - g2[0] ** 2 - g2[1] ** 2;
  const b2 = g1[2] ** 2 - g2[2] ** 2;
  const den = a1 * a1 + a2 * a2;
  const x = den > 0 ? -(a1 * b1 + a2 * b2) / den : 0;
  let f = x > 0 ? 1 / Math.sqrt(x) : 0;
  if (!(f >= 0.4 * width && f <= 2 * width)) f = 0.8 * width; // looking almost straight does not define f

  const unK = (g) => [g[0] / f, g[1] / f, g[2]];
  let [r1, r2, t] = [unK(g1), unK(g2), unK(g3)];
  let scale = (Math.hypot(...r1) + Math.hypot(...r2)) / 2;
  if (t[2] < 0) scale = -scale;
  [r1, r2, t] = [r1, r2, t].map((v) => v.map((c) => c / scale));
  let n = [
    r1[1] * r2[2] - r1[2] * r2[1],
    r1[2] * r2[0] - r1[0] * r2[2],
    r1[0] * r2[1] - r1[1] * r2[0],
  ];
  const len = Math.hypot(...n);
  const sign = n[0] * t[0] + n[1] * t[1] + n[2] * t[2] > 0 ? -1 : 1; // points to the camera
  n = n.map((c) => (sign * c) / len);
  const col = [scale * f * n[0], scale * f * n[1], scale * n[2]];
  const P = [0, 1, 2].map((i) => [g1[i], g2[i], col[i], g3[i]].map((c) => c / scale));
  return [
    P[0].map((p, j) => p + cx * P[2][j]),
    P[1].map((p, j) => p + cy * P[2][j]),
    P[2],
  ];
}

export function project(P, u, v, h = 0) {
  const w = P[2][0] * u + P[2][1] * v + P[2][2] * h + P[2][3];
  return [
    (P[0][0] * u + P[0][1] * v + P[0][2] * h + P[0][3]) / w,
    (P[1][0] * u + P[1][1] * v + P[1][2] * h + P[1][3]) / w,
  ];
}

// Crop rectangle in the image and base polygon of the square in crop coordinates.
export function squareCrop(P, index) {
  const col = index % 8;
  const row = Math.floor(index / 8);
  const i = FOOTPRINT_INSET;
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (const h of [0, PIECE_HEIGHT]) {
    for (const [du, dv] of [[i, i], [1 - i, i], [1 - i, 1 - i], [i, 1 - i]]) {
      const p = project(P, col + du, row + dv, h);
      for (let k = 0; k < 2; k++) {
        lo[k] = Math.min(lo[k], p[k]);
        hi[k] = Math.max(hi[k], p[k]);
      }
    }
  }
  let w = hi[0] - lo[0];
  let h = hi[1] - lo[1];
  if (w / h > CROP_W / CROP_H) h = (w * CROP_H) / CROP_W;
  else w = (h * CROP_W) / CROP_H;
  const x0 = (lo[0] + hi[0]) / 2 - w / 2;
  const y0 = (lo[1] + hi[1]) / 2 - h / 2;
  const poly = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([du, dv]) => {
    const [x, y] = project(P, col + du, row + dv);
    return [(x - x0) * (CROP_W / w), (y - y0) * (CROP_H / h)];
  });
  return { x0, y0, w, h, poly };
}
