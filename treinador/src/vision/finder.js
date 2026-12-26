// Acha o tabuleiro sem marcadores e sem cantos iniciais: detecta cruzamentos em xadrez
// na imagem inteira, cresce uma grade a partir deles e escolhe o encaixe 8x8.
import { applyH, fitH, ransacH, BOARD_CORNERS } from './homography.js';
import { subpixel, edgeScore, createLineTracker } from './lines.js';

const RING = [[5, 0], [5, 2], [4, 4], [2, 5], [0, 5], [-2, 5], [-4, 4], [-5, 2], [-5, 0], [-5, -2], [-4, -4], [-2, -5], [0, -5], [2, -5], [4, -4], [5, -2]];

function blur({ width, height, data }) {
  const out = new Uint8Array(data.length);
  for (let y = 1; y < height - 1; y++) for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
    out[i] = (4 * data[i] + 2 * (data[i - 1] + data[i + 1] + data[i - width] + data[i + width])
      + data[i - width - 1] + data[i - width + 1] + data[i + width - 1] + data[i + width + 1]) >> 4;
  }
  return { width, height, data: out };
}

/** Pontos onde quadrantes opostos se alternam (detector ChESS, Bennett e Lasenby). */
export function crossings(gray, limit = 500) {
  const { width, height, data } = blur(gray);
  const off = RING.map(([x, y]) => y * width + x);
  const resp = new Float32Array(width * height);
  const v = new Int32Array(16);
  for (let y = 6; y < height - 6; y++) for (let x = 6, i = y * width + 6; x < width - 6; x++, i++) {
    // corte rápido: sem contraste entre quadrantes não há cruzamento
    const q = data[i + off[0]] + data[i + off[8]] - data[i + off[4]] - data[i + off[12]];
    const r = data[i + off[2]] + data[i + off[10]] - data[i + off[6]] - data[i + off[14]];
    if (Math.abs(q) + Math.abs(r) < 40) continue;
    let ring = 0;
    for (let n = 0; n < 16; n++) ring += v[n] = data[i + off[n]];
    let sum = 0, diff = 0;
    for (let n = 0; n < 4; n++) sum += Math.abs(v[n] + v[n + 8] - v[n + 4] - v[n + 12]);
    for (let n = 0; n < 8; n++) diff += Math.abs(v[n] - v[n + 8]);
    const center = (data[i] + data[i - 1] + data[i + 1] + data[i - width] + data[i + width]) / 5;
    resp[i] = sum - diff - Math.abs(ring - 16 * center);
  }
  const found = [];
  for (let y = 8; y < height - 8; y++) for (let x = 8, i = y * width + 8; x < width - 8; x++, i++) {
    const s = resp[i];
    if (s < 60) continue;
    let max = true;
    for (let dy = -6; dy <= 6 && max; dy++) for (let dx = -6; dx <= 6; dx++) {
      const j = i + dy * width + dx;
      if (resp[j] > s || (resp[j] === s && j < i)) { max = false; break; }
    }
    if (max) found.push({ x, y, s });
  }
  found.sort((a, b) => b.s - a.s);
  return found.slice(0, limit).map((c) => {
    const p = subpixel(gray, [c.x, c.y], 4);
    return p ? { x: p[0], y: p[1], s: c.s } : c;
  });
}

const nearest = (points, x, y, max) => {
  let best = null, dist = max;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < dist) { dist = d; best = p; }
  }
  return best;
};

// Cresce a grade a partir de um cruzamento e dos dois vizinhos a e b.
function grow(points, seed, a, b) {
  const grid = new Map([['0,0', { i: 0, j: 0, p: seed }], ['1,0', { i: 1, j: 0, p: a }], ['0,1', { i: 0, j: 1, p: b }]]);
  const used = new Set([seed, a, b]);
  let lo = [0, 0], hi = [1, 1];
  let added = true;
  while (added) {
    added = false;
    for (const node of [...grid.values()]) {
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = node.i + di, j = node.j + dj, key = `${i},${j}`;
        if (grid.has(key)) continue;
        // no máximo 7 cruzamentos internos por direção
        if (Math.max(hi[0], i) - Math.min(lo[0], i) > 6 || Math.max(hi[1], j) - Math.min(lo[1], j) > 6) continue;
        // passo local: repete o vetor já conhecido na mesma direção
        const back = grid.get(`${node.i - di},${node.j - dj}`);
        let vx, vy;
        if (back) { vx = node.p.x - back.p.x; vy = node.p.y - back.p.y; } else {
          let ref = null;
          for (const [oi, oj] of [[dj, di], [-dj, -di]]) {
            const m = grid.get(`${node.i + oi},${node.j + oj}`);
            const n = grid.get(`${node.i + oi + di},${node.j + oj + dj}`);
            if (m && n) { ref = [n.p.x - m.p.x, n.p.y - m.p.y]; break; }
          }
          if (!ref) {
            const axis = di ? [a, seed] : [b, seed];
            const sign = di || dj;
            ref = [sign * (axis[0].x - axis[1].x), sign * (axis[0].y - axis[1].y)];
          }
          [vx, vy] = ref;
        }
        const hit = nearest(points, node.p.x + vx, node.p.y + vy, 0.25 * Math.hypot(vx, vy));
        if (!hit || used.has(hit)) continue;
        grid.set(key, { i, j, p: hit });
        used.add(hit);
        lo = [Math.min(lo[0], i), Math.min(lo[1], j)];
        hi = [Math.max(hi[0], i), Math.max(hi[1], j)];
        added = true;
      }
    }
  }
  return { nodes: [...grid.values()], lo, hi };
}

function grids(points) {
  const out = [];
  const covered = new Set();
  for (const seed of points.slice(0, 200)) {
    if (covered.has(seed)) continue;
    const near = points
      .filter((p) => p !== seed)
      .map((p) => ({ p, dx: p.x - seed.x, dy: p.y - seed.y, d: Math.hypot(p.x - seed.x, p.y - seed.y) }))
      .filter((n) => n.d > 10 && n.d < 160)
      .sort((m, n) => m.d - n.d)
      .slice(0, 6);
    let best = null;
    for (const a of near.slice(0, 3)) for (const b of near) {
      const cos = (a.dx * b.dx + a.dy * b.dy) / a.d / b.d;
      if (b === a || Math.abs(cos) > 0.55 || b.d > 2.2 * a.d) continue;
      const g = grow(points, seed, a.p, b.p);
      if (!best || g.nodes.length > best.nodes.length) best = g;
    }
    if (!best || best.nodes.length < 12) continue;
    best.nodes.forEach((n) => covered.add(n.p));
    out.push(best);
  }
  return out.sort((a, b) => b.nodes.length - a.nodes.length).slice(0, 4);
}

/**
 * @returns cantos em sentido horário na imagem, com a casa de corners[0] clara
 *          (falta saber o lado das brancas), ou null.
 */
export function findBoard(gray) {
  const points = crossings(gray);
  const candidates = new Map();
  for (const g of grids(points)) {
    // A grade pode ter pego algum ponto de peça: fica só com o que concorda com uma perspectiva.
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647; // mesmo quadro, mesma resposta
    const fit = ransacH(g.nodes.map((n) => [n.i, n.j]), g.nodes.map((n) => [n.p.x, n.p.y]), 4, 200, random);
    if (!fit || fit.inliers.length < 12) continue;
    // Com a perspectiva estimada, recolhe todos os cruzamentos que caem em posições inteiras,
    // inclusive os que o crescimento passo a passo não alcançou (ou alcançou errado).
    let h0 = fit.h;
    let nodes = [];
    for (let pass = 0; pass < 2 && h0; pass++) {
      nodes = [];
      for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) {
        const [x, y] = applyH(h0, [i, j]);
        if (x < 0 || y < 0 || x >= gray.width || y >= gray.height) continue;
        const [ux, uy] = applyH(h0, [i + 1, j]);
        const [vx, vy] = applyH(h0, [i, j + 1]);
        const hit = nearest(points, x, y, 0.2 * Math.min(Math.hypot(ux - x, uy - y), Math.hypot(vx - x, vy - y)));
        if (hit) nodes.push({ i, j, p: hit });
      }
      if (nodes.length < 12) break;
      h0 = fitH(nodes.map((n) => [n.i, n.j]), nodes.map((n) => [n.p.x, n.p.y]));
    }
    if (nodes.length < 12) continue;
    for (let ox = -6; ox <= 14; ox++) for (let oy = -6; oy <= 14; oy++) {
      // os cruzamentos internos do tabuleiro são os de 1 a 7
      const inside = nodes.filter((n) => n.i + ox >= 1 && n.i + ox <= 7 && n.j + oy >= 1 && n.j + oy <= 7);
      if (inside.length < 20) continue;
      const h = fitH(inside.map((n) => [n.i + ox, n.j + oy]), inside.map((n) => [n.p.x, n.p.y]));
      if (!h) continue;
      let corners = BOARD_CORNERS.map((c) => applyH(h, c));
      // sentido horário na tela (y para baixo)
      const [p0, p1, p2] = corners;
      if ((p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0]) < 0) corners = [corners[0], corners[3], corners[2], corners[1]];
      for (const turn of [0, 1]) {
        const c = [0, 1, 2, 3].map((k) => corners[(k + turn) % 4]);
        const hc = fitH(BOARD_CORNERS, c);
        if (!hc) continue;
        const score = edgeScore(gray, hc, true);
        // Uma casa de desvio com giro de 90° também alterna cores: decide quem explica mais casas
        // e mais cruzamentos ao mesmo tempo.
        const value = 3 * score.total + score.min + inside.length / 49;
        if (score.min < 0.5) continue;
        const key = c.map((p) => `${Math.round(p[0] / 8)},${Math.round(p[1] / 8)}`).sort().join(';');
        if (!(candidates.get(key)?.value >= value)) candidates.set(key, { value, corners: c });
      }
    }
  }
  // Refina os melhores antes de decidir: com os cantos em subpixel a diferença fica clara.
  let best = null;
  for (const cand of [...candidates.values()].sort((a, b) => b.value - a.value).slice(0, 5)) {
    const tracker = createLineTracker();
    tracker.init(gray, cand.corners);
    const refined = tracker.track(gray);
    if (!refined) continue;
    const score = edgeScore(gray, refined.h, true);
    const value = 3 * score.total + score.min + refined.confidence;
    if (score.min >= 0.75 && (!best || value > best.value)) best = { value, corners: refined.corners };
  }
  if (!best) return null;
  // Das duas rotações que sobram (180°), começa pelo canto mais alto e à esquerda.
  const c = best.corners;
  return c[0][0] + c[0][1] <= c[2][0] + c[2][1] ? c : [c[2], c[3], c[0], c[1]];
}
