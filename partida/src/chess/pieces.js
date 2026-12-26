// Silhuetas próprias das peças (não dependem da fonte do navegador). Caixa de 100×100.
import { isWhite } from './board.js';

const BASE = [[24, 90], [24, 80], [76, 80], [76, 90]];

const SHAPES = {
  p: { polygons: [[[36, 80], [44, 48], [56, 48], [64, 80]], BASE], circles: [[50, 36, 15]] },
  r: {
    polygons: [[[32, 80], [35, 40], [27, 40], [27, 18], [38, 18], [38, 27], [45, 27], [45, 18],
      [55, 18], [55, 27], [62, 27], [62, 18], [73, 18], [73, 40], [65, 40], [68, 80]], BASE],
  },
  n: {
    polygons: [[[34, 80], [38, 62], [50, 50], [28, 58], [18, 48], [38, 24], [44, 10], [52, 20],
      [68, 28], [76, 50], [72, 80]], BASE],
    eyes: [[46, 32, 4]],
  },
  b: {
    polygons: [[[36, 80], [42, 66], [30, 48], [50, 18], [70, 48], [58, 66], [64, 80]], BASE],
    circles: [[50, 15, 7]],
    lines: [[[50, 34], [50, 56]], [[41, 43], [59, 43]]],
  },
  q: {
    polygons: [[[30, 80], [16, 30], [34, 52], [33, 20], [46, 50], [50, 16], [54, 50], [67, 20],
      [66, 52], [84, 30], [70, 80]], BASE],
    circles: [[16, 27, 6], [33, 17, 6], [50, 13, 6], [67, 17, 6], [84, 27, 6]],
  },
  k: {
    polygons: [[[30, 80], [18, 50], [30, 38], [50, 46], [70, 38], [82, 50], [70, 80]],
      [[45, 46], [45, 26], [34, 26], [34, 17], [45, 17], [45, 6], [55, 6], [55, 17], [66, 17],
        [66, 26], [55, 26], [55, 46]], BASE],
  },
};

export function drawPiece(ctx, piece, x, y, size) {
  const shape = SHAPES[piece.toLowerCase()];
  const k = size / 100;
  const fill = isWhite(piece) ? '#ffffff' : '#111111';
  const stroke = isWhite(piece) ? '#111111' : '#ffffff';
  const at = ([px, py]) => [x + px * k, y + py * k];
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5 * k;
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  const circle = ([cx, cy, r], color) => {
    ctx.beginPath();
    ctx.arc(...at([cx, cy]), r * k, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  };
  for (const points of shape.polygons) {
    ctx.beginPath();
    points.forEach((p) => ctx.lineTo(...at(p)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
  }
  for (const c of shape.circles ?? []) circle(c, fill);
  for (const c of shape.eyes ?? []) circle(c, stroke);
  for (const [a, b] of shape.lines ?? []) {
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.stroke();
  }
}
