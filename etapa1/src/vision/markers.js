// Localiza o tabuleiro pelos marcadores impressos. Cada quadro é independente.
import { AR } from './vendor/aruco.js';
import { applyH, fitH, ransacH, BOARD_CORNERS } from './homography.js';
import { toGray, sample } from './image.js';

export const DICTIONARY = 'ARUCO_MIP_36h12';

/**
 * Posição dos marcadores em unidades de casa (origem no canto a8, x para h8, y para a1).
 * `size` é o lado do quadrado preto (60 mm em casas de 50 mm; ver marcadores.svg). O padrão é só um chute
 * de um marcador na diagonal de cada canto: para acertar, calibre com learnLayout().
 */
export function defaultLayout({ size = 1.2, gap = 0.3 } = {}) {
  const lo = -gap - size, hi = 8 + gap;
  const square = (x, y) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
  return { 0: square(lo, lo), 1: square(hi, lo), 2: square(hi, hi), 3: square(lo, hi) };
}

// Ajusta uma reta à borda preto→branco do marcador, com precisão de subpixel.
function edgeLine(gray, a, b, reach) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;
  const pts = [];
  for (let t = 0.12; t <= 0.89; t += 0.07) {
    const px = a[0] + dx * t, py = a[1] + dy * t;
    let best = 0, at = 0;
    const g = [];
    for (let s = -reach; s <= reach; s++) {
      g.push(Math.abs(sample(gray, px + nx * (s + 0.5), py + ny * (s + 0.5)) - sample(gray, px + nx * (s - 0.5), py + ny * (s - 0.5))));
    }
    for (let k = 0; k < g.length; k++) if (g[k] > best) { best = g[k]; at = k; }
    if (best < 8 || at === 0 || at === g.length - 1) continue;
    const den = g[at - 1] - 2 * g[at] + g[at + 1];
    const s = at - reach + (den ? (0.5 * (g[at - 1] - g[at + 1])) / den : 0);
    pts.push([px + nx * s, py + ny * s]);
  }
  if (pts.length < 5) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { x: mx, y: my, ux: Math.cos(ang), uy: Math.sin(ang) };
}

function refine(gray, c) {
  const side = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
  const reach = Math.max(2, Math.min(6, Math.round(side / 12)));
  const lines = [0, 1, 2, 3].map((i) => edgeLine(gray, c[i], c[(i + 1) % 4], reach));
  return c.map((p, i) => {
    const a = lines[(i + 3) % 4], b = lines[i];
    if (!a || !b) return p;
    const den = a.ux * b.uy - a.uy * b.ux;
    if (Math.abs(den) < 1e-6) return p;
    const t = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / den;
    const q = [a.x + t * a.ux, a.y + t * a.uy];
    return Math.hypot(q[0] - p[0], q[1] - p[1]) <= reach + 1 ? q : p;
  });
}

export function createMarkerLocator({ layout = null } = {}) {
  const detector = new AR.Detector({ dictionaryName: DICTIONARY, maxHammingDistance: 5 });
  let current = layout || defaultLayout();
  let calibrated = !!layout;

  // Passadas extras com janela maior recuperam marcadores borrados ou mal iluminados.
  function detectRaw(imageData) {
    const byId = new Map();
    const wanted = Object.keys(current).length;
    for (const kernel of [2, 5, 10]) {
      detector.kernelSize = kernel;
      for (const m of detector.detect(imageData)) if (current[m.id] && !byId.has(m.id)) byId.set(m.id, m);
      if (byId.size === wanted) break;
    }
    return [...byId.values()];
  }

  function detect(imageData, gray = toGray(imageData)) {
    return detectRaw(imageData)
      .map((m) => ({ id: m.id, corners: refine(gray, m.corners.map((p) => [p.x, p.y])) }));
  }

  return {
    get layout() { return current; },
    get calibrated() { return calibrated; },
    detect,
    /** Aprende onde os marcadores estão a partir dos 4 cantos marcados à mão num quadro. */
    learnLayout(imageData, boardCorners) {
      const h = fitH(boardCorners, BOARD_CORNERS);
      const found = detect(imageData);
      if (!h || !found.length) return null;
      current = Object.fromEntries(found.map((m) => [m.id, m.corners.map((p) => applyH(h, p))]));
      calibrated = true;
      return current;
    },
    reset() {
      current = defaultLayout();
      calibrated = false;
    },
    /** @returns {{corners, confidence, h, markers}|null} */
    locate(imageData, gray) {
      const found = detect(imageData, gray);
      if (!found.length) return null;
      const src = found.flatMap((m) => current[m.id]);
      const dst = found.flatMap((m) => m.corners);
      const tol = Math.max(2, imageData.width / 320);
      const fit = ransacH(src, dst, tol, 60);
      if (!fit) return null;
      const used = new Set(fit.inliers.map((i) => i >> 2)).size;
      // Com um só marcador a extrapolação erra por várias casas: melhor dizer que não achou.
      if (used < 2) return null;
      const confidence = [0, 0, 0.8, 0.95, 1][used] * (fit.inliers.length / src.length) * (calibrated ? 1 : 0.4);
      return { corners: BOARD_CORNERS.map((p) => applyH(fit.h, p)), confidence, h: fit.h, markers: used };
    },
  };
}
