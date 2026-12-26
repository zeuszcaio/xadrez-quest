// Imagem RGBA + 4 cantos -> tensor [64, 4, 96, 64] em 0..1 (RGB + máscara da casa).
import { CROP_W, CROP_H, projection, squareCrop } from './geometry.js';

export const CHANNELS = 4;
export const TENSOR_SHAPE = [64, CHANNELS, CROP_H, CROP_W];
const PLANE = CROP_W * CROP_H;

function inside(poly, x, y) {
  let pos = true;
  let neg = true;
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = poly[k];
    const [bx, by] = poly[(k + 1) % 4];
    const s = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (s < 0) pos = false;
    if (s > 0) neg = false;
  }
  return pos || neg;
}

/**
 * @param {Uint8ClampedArray|Uint8Array} rgba pixels do quadro inteiro
 * @param {number} width
 * @param {number} height
 * @param {[number, number][]} corners a8, h8, h1, a1
 * @param {Float32Array} [out] buffer reutilizável de 64*4*96*64 posições
 */
export function boardTensor(rgba, width, height, corners, out = new Float32Array(64 * CHANNELS * PLANE)) {
  const P = projection(corners, width, height);
  const x1 = new Int32Array(CROP_W);
  const x2 = new Int32Array(CROP_W);
  const fx = new Float32Array(CROP_W);
  for (let index = 0; index < 64; index++) {
    const { x0, y0, w, h, poly } = squareCrop(P, index);
    for (let i = 0; i < CROP_W; i++) {
      const x = Math.min(Math.max(x0 + (i + 0.5) * (w / CROP_W) - 0.5, 0), width - 1);
      x1[i] = Math.floor(x);
      x2[i] = Math.min(x1[i] + 1, width - 1);
      fx[i] = x - x1[i];
    }
    const base = index * CHANNELS * PLANE;
    for (let j = 0; j < CROP_H; j++) {
      const y = Math.min(Math.max(y0 + (j + 0.5) * (h / CROP_H) - 0.5, 0), height - 1);
      const ya = Math.floor(y);
      const yb = Math.min(ya + 1, height - 1);
      const fy = y - ya;
      for (let i = 0; i < CROP_W; i++) {
        const at = j * CROP_W + i;
        const tl = (ya * width + x1[i]) * 4;
        const tr = (ya * width + x2[i]) * 4;
        const bl = (yb * width + x1[i]) * 4;
        const br = (yb * width + x2[i]) * 4;
        for (let c = 0; c < 3; c++) {
          const top = rgba[tl + c] + (rgba[tr + c] - rgba[tl + c]) * fx[i];
          const bottom = rgba[bl + c] + (rgba[br + c] - rgba[bl + c]) * fx[i];
          out[base + c * PLANE + at] = Math.floor(top + (bottom - top) * fy + 0.5) / 255;
        }
        out[base + 3 * PLANE + at] = inside(poly, i + 0.5, j + 0.5) ? 1 : 0;
      }
    }
  }
  return out;
}
