// Sem marcadores: parte de 4 cantos conhecidos e acompanha os 49 cruzamentos
// internos do tabuleiro de um quadro para o outro.
import { applyH, fitH, ransacH, BOARD_CORNERS } from './homography.js';
import { sample } from './image.js';

const SMALL = 8;
export const MIN_EDGE = 0.75;
const SOLID = 0.375; // casas inequívocas que cada fileira de fora precisa ter
// (pior das quatro fileiras de fora, numa escala de 0 a 1)

function shrink({ width, height, data }) {
  const w = (width / SMALL) | 0, h = (height / SMALL) | 0;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h * SMALL; y++)
    for (let x = 0; x < w * SMALL; x++) out[((y / SMALL) | 0) * w + ((x / SMALL) | 0)] += data[y * width + x] / SMALL ** 2;
  return { w, h, data: out };
}

// Deslocamento global (movimento de cabeça é quase uma translação na imagem).
function globalShift(a, b) {
  const R = Math.round(a.w / 5);
  let best = Infinity, bx = 0, by = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let sum = 0, n = 0;
    for (let y = R; y < a.h - R; y += 2) for (let x = R; x < a.w - R; x += 2) {
      sum += Math.abs(a.data[y * a.w + x] - b.data[(y + dy) * a.w + x + dx]);
      n++;
    }
    if (sum / n < best) { best = sum / n; bx = dx; by = dy; }
  }
  return [bx * SMALL, by * SMALL];
}

// Contraste em xadrez num anel: amostra os quatro quadrantes ao redor do ponto.
// Positivo quando os quadrantes (+,+) e (-,-) são os claros.
function saddle(gray, x, y, ux, uy, vx, vy) {
  const q = (s, t) => sample(gray, x + s * ux + t * vx, y + s * uy + t * vy);
  const a = q(1, 1), b = q(-1, 1), c = q(-1, -1), d = q(1, -1);
  return { contrast: (a + c - b - d) / 2, noise: (Math.abs(a - c) + Math.abs(b - d)) / 2 };
}

// Refino de subpixel: no cruzamento, o gradiente de cada ponto da janela é
// perpendicular à reta que o liga ao centro.
export function subpixel(gray, [x, y], win) {
  let cx = x, cy = y;
  for (let it = 0; it < 5; it++) {
    let a = 0, b = 0, c = 0, p = 0, q = 0;
    for (let dy = -win; dy <= win; dy++) for (let dx = -win; dx <= win; dx++) {
      const px = cx + dx, py = cy + dy;
      const gx = sample(gray, px + 1, py) - sample(gray, px - 1, py);
      const gy = sample(gray, px, py + 1) - sample(gray, px, py - 1);
      a += gx * gx; b += gx * gy; c += gy * gy;
      p += gx * gx * px + gx * gy * py;
      q += gx * gy * px + gy * gy * py;
    }
    const det = a * c - b * b;
    if (det < 1e-6) return null;
    const nx = (c * p - b * q) / det, ny = (a * q - b * p) / det;
    const moved = Math.hypot(nx - cx, ny - cy);
    cx = nx; cy = ny;
    if (moved < 0.05) break;
  }
  // Fugiu da janela: era uma borda reta ou uma peça, não um cruzamento.
  return Math.hypot(cx - x, cy - y) <= win * 1.5 ? [cx, cy] : null;
}

// Os cruzamentos se repetem: um encaixe 2 casas para o lado também "fecha". Aqui conferimos
// se as quatro fileiras de fora ainda alternam claro e escuro (borda e mesa não alternam).
// Amostra perto dos cantos de cada casa, onde a peça não cobre. Devolve a pior das quatro.
export function edgeScore(gray, h, detail = false) {
  const cells = [];
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const v = [[0.11, 0.11], [0.89, 0.11], [0.11, 0.89], [0.89, 0.89]]
      .map(([u, w]) => sample(gray, ...applyH(h, [i + u, j + w])));
    const sorted = v.slice().sort((a, b) => a - b);
    cells.push({ i, j, light: (i + j) % 2 === 0, v, mid: (sorted[1] + sorted[2]) / 2 });
  }
  const median = (light) => cells.filter((c) => c.light === light).map((c) => c.mid).sort((a, b) => a - b)[16];
  const light = median(true), dark = median(false);
  if (light - dark < 15) return detail ? { min: 0, total: 0 } : 0;
  // Basta metade das amostras: uma peça (a sua ou a da frente) pode cobrir parte da casa.
  // A margem faz a mesa, de tom intermediário, não passar nem por clara nem por escura.
  const mid = (light + dark) / 2, margin = 0.15 * (light - dark);
  const count = (c, light) => c.v.filter((v) => (light ? v > mid + margin : v < mid - margin)).length;
  const ok = (c) => count(c, c.light) >= 2;
  // Numa casa de verdade os tons certos costumam ganhar dos opostos. A moldura com um filete
  // escuro dá metade de cada tom em toda "casa" e passaria por uma nona fileira: aí ela reprova.
  const clear = (c) => ok(c) && count(c, c.light) > count(c, !c.light);
  const edges = [(c) => c.i === 0, (c) => c.i === 7, (c) => c.j === 0, (c) => c.j === 7];
  const worst = (test) => Math.min(...edges.map((edge) => cells.filter((c) => edge(c) && test(c)).length / 8));
  const solid = worst(clear);
  const min = solid >= SOLID ? worst(ok) : solid;
  return detail ? { min, total: cells.filter(ok).length / 64 } : min;
}

function still(a, b) {
  const p = BOARD_CORNERS.map((c) => applyH(a, c));
  const side = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) / 8;
  return BOARD_CORNERS.every((c, i) => Math.hypot(applyH(b, c)[0] - p[i][0], applyH(b, c)[1] - p[i][1]) < 0.35 * side);
}

export function createLineTracker() {
  let h = null, small = null, misses = 0;

  return {
    /** Começa (ou recomeça) a partir de cantos conhecidos em `gray`. */
    init(gray, corners) {
      h = fitH(BOARD_CORNERS, corners);
      small = shrink(gray);
      misses = 0;
    },
    get active() { return !!h; },
    get misses() { return misses; },
    /** @returns {{corners, confidence, h}|null} null = perdeu o tabuleiro. */
    track(gray) {
      if (!h) return null;
      const nowSmall = shrink(gray);
      const [sx, sy] = globalShift(small, nowSmall);
      let guess = h;
      const moved = BOARD_CORNERS.map((p) => applyH(h, p)).map(([x, y]) => [x + sx, y + sy]);
      guess = fitH(BOARD_CORNERS, moved);
      let result = null;
      for (let pass = 0; pass < 2 && guess; pass++) {
        const src = [], dst = [];
        for (let j = 1; j < 8; j++) for (let i = 1; i < 8; i++) {
          const p = applyH(guess, [i, j]);
          const pu = applyH(guess, [i + 0.22, j]), pv = applyH(guess, [i, j + 0.22]);
          const ux = pu[0] - p[0], uy = pu[1] - p[1], vx = pv[0] - p[0], vy = pv[1] - p[1];
          if (p[0] < 4 || p[1] < 4 || p[0] > gray.width - 4 || p[1] > gray.height - 4) continue;
          const cell = Math.hypot(ux, uy) / 0.22;
          const R = Math.round(cell * (pass ? 0.15 : 0.3));
          // a8 é casa clara: a cor esperada em cada cruzamento é conhecida.
          const sign = (i + j) % 2 ? -1 : 1;
          let best = 0;
          const scores = [];
          for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
            const s = saddle(gray, p[0] + dx, p[1] + dy, ux, uy, vx, vy);
            const v = s.contrast * sign - s.noise;
            if (v > 0) scores.push([v, dx, dy]);
            if (v > best) best = v;
          }
          if (best < 25) continue;
          // A resposta é um platô em volta do cruzamento: parte do centro dele.
          const top = scores.filter((s) => s[0] > 0.8 * best);
          const start = [p[0] + top.reduce((a, s) => a + s[1], 0) / top.length, p[1] + top.reduce((a, s) => a + s[2], 0) / top.length];
          const point = subpixel(gray, start, Math.max(3, Math.min(8, Math.round(cell * 0.12))));
          if (!point) continue;
          src.push([i, j]);
          dst.push(point);
        }
        if (src.length < 10) { result = null; break; }
        const fit = ransacH(src, dst, Math.max(2, gray.width / 320) * (pass ? 1 : 2), 120);
        if (!fit || fit.inliers.length < 10) { result = null; break; }
        guess = fit.h;
        result = { h: guess, inliers: fit.inliers.length };
      }
      // Um encaixe quase parado não pode ter pulado de casa: vale mesmo com a mão sobre a borda.
      // Longe do anterior, só vale se as quatro fileiras de fora conferirem.
      // O estado bom fica guardado: a próxima tentativa parte dele.
      if (!result || result.inliers < 14 || (!still(h, result.h) && edgeScore(gray, result.h) < MIN_EDGE)) { misses++; return null; }
      misses = 0;
      h = result.h;
      small = nowSmall;
      return { h, corners: BOARD_CORNERS.map((p) => applyH(h, p)), confidence: Math.min(1, result.inliers / 36) };
    },
  };
}
