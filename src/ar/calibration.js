// Calibração única no espaço do óculos (interfaces v5, "Tabuleiro fixo"). Sem dependência do
// navegador: recebe poses da cabeça no referencial da âncora e cantos vistos pela câmera.
//
// Ajusta juntos o tabuleiro (posição, giro e lado), a câmera em relação à cabeça (posição e
// giro), a lente (distância focal) e o atraso do vídeo, por mínimos quadrados com valores
// iniciais e folgas. Os valores iniciais vêm de um levantamento de terceiros no Quest 3S
// (não medidos neste óculos); o ajuste os corrige.

export const CAMERA_PRIOR = {
  focal: 0.672,                  // distância focal / largura da imagem (≈73° na horizontal)
  tx: 0, ty: -0.013, tz: -0.075, // lente em relação à cabeça, em metros
  pitch: -0.105, yaw: 0, roll: 0, // radianos; negativo = câmera voltada para baixo
  latency: 0.1,                  // segundos
};
const CAMERA_SIGMA = { focal: 0.04, tx: 0.04, ty: 0.02, tz: 0.03, pitch: 0.08, yaw: 0.05, roll: 0.03, latency: 0.06 };
// Quanto o tabuleiro ajustado pode se afastar dos cantos tocados.
const BOARD_SIGMA = { x: 0.015, y: 0.015, z: 0.015, angle: 0.04, size: 0.012 };
const PIXEL_SIGMA = 4;
const MAX_STILL = 40, MAX_MOVING = 40;
export const STILL_SPEED = 0.09; // rad/s (≈5°/s)

const CAMERA_KEYS = Object.keys(CAMERA_PRIOR);
const BOARD_KEYS = Object.keys(BOARD_SIGMA);

// Quaternions como [x, y, z, w].
export function rotate([x, y, z, w], [a, b, c]) {
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}
export const conjugate = ([x, y, z, w]) => [-x, -y, -z, w];

function mix(q, r, k) {
  const sign = q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3] < 0 ? -1 : 1;
  const out = q.map((v, i) => v * (1 - k) + r[i] * sign * k);
  const n = Math.hypot(...out);
  return out.map((v) => v / n);
}

const angleBetween = (q, r) => 2 * Math.acos(Math.min(1, Math.abs(q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3])));

const STALE_MS = 200;

/** Guarda as poses recentes da cabeça para saber onde ela estava quando o quadro foi captado. */
export function createPoseBuffer(keepMs = 1500) {
  const list = []; // { t, p: [x,y,z], q: [x,y,z,w] }
  const at = (t) => {
    // Sem pose daquele instante (âncora ou cabeça não rastreadas), não há o que prever.
    if (!list.length || t > list.at(-1).t + STALE_MS || t < list[0].t - STALE_MS) return null;
    let i = list.length - 1;
    while (i > 0 && list[i - 1].t >= t) i--;
    const b = list[i], a = list[i - 1] ?? b;
    const k = b.t === a.t ? 1 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    return { t, p: a.p.map((v, n) => v + (b.p[n] - v) * k), q: mix(a.q, b.q, k) };
  };
  return {
    add(t, p, q) {
      list.push({ t, p, q });
      while (list.length && list[0].t < t - keepMs) list.shift();
    },
    at,
    /** Velocidade de giro (rad/s) em torno do instante t. */
    speed(t) {
      const a = at(t - 40), b = at(t + 40);
      return a && b ? angleBetween(a.q, b.q) / 0.08 : 0;
    },
    /** Trecho de poses em volta de t, para o ajuste poder variar o atraso. */
    window(t, before = 420, after = 40) {
      const out = [];
      const clamp = (s) => Math.min(list.at(-1).t, Math.max(list[0].t, s));
      for (let s = t - before; s <= t + after; s += 20) out.push(at(clamp(s)));
      return out;
    },
    clear() { list.length = 0; },
  };
}

function poseAt(window, t) {
  const step = 20;
  const k = Math.min(window.length - 1, Math.max(0, (t - window[0].t) / step));
  const i = Math.floor(k), a = window[i], b = window[i + 1] ?? a;
  return { p: a.p.map((v, n) => v + (b.p[n] - v) * (k - i)), q: mix(a.q, b.q, k - i) };
}

/**
 * De onde a câmera vê o tabuleiro (graus) e para onde a altura vai na imagem (pixels).
 * `azimuth`: 0 = do lado das brancas, positivo para o lado da coluna h. `elevation`: acima do
 * plano (90 = de cima). `up[i]`: deslocamento na imagem de um ponto uma casa acima do canto i
 * (a8, h8, h1, a1); null se algum ficar atrás da câmera.
 */
export function boardView(board, pose, camera, width, height) {
  const lens = rotate(pose.q, [camera.tx, camera.ty, camera.tz]);
  const d = [board.x, board.y, board.z].map((v, i) => pose.p[i] + lens[i] - v);
  const c = Math.cos(board.angle), s = Math.sin(board.angle);
  const right = d[0] * c - d[2] * s, near = d[0] * s + d[2] * c;
  const up = boardCorners3D(board).map(([x, y, z]) => {
    const base = project([x, y, z], pose, camera, width, height);
    const top = project([x, y + board.size / 8, z], pose, camera, width, height);
    return base && top && [top[0] - base[0], top[1] - base[1]];
  });
  return {
    azimuth: Math.atan2(right, near) * 180 / Math.PI,
    elevation: Math.atan2(d[1], Math.hypot(right, near)) * 180 / Math.PI,
    up: up.every(Boolean) ? up : null,
  };
}

/** Cantos a8, h8, h1, a1 no referencial da âncora (y para cima, a8→h8 em +x sem giro). */
export function boardCorners3D({ x, y, z, angle, size }) {
  const h = size / 2, c = Math.cos(angle), s = Math.sin(angle);
  return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([u, v]) => [x + u * c + v * s, y, z - u * s + v * c]);
}

/**
 * Ponto do tabuleiro em unidades de casa: `file` 0 na borda da coluna a e 8 na da h; `rank` 0
 * na borda das brancas e 8 na das pretas. `corners` é o que boardCorners3D devolve.
 */
export function squarePoint([a8, h8, h1, a1], file, rank) {
  const u = file / 8, v = rank / 8;
  return a1.map((value, i) => (value * (1 - u) + h1[i] * u) * (1 - v) + (a8[i] * (1 - u) + h8[i] * u) * v);
}

/** Ponto do mundo -> pixel da câmera; null se estiver atrás dela. */
export function project(point, pose, camera, width, height) {
  const rel = [point[0] - pose.p[0], point[1] - pose.p[1], point[2] - pose.p[2]];
  const head = rotate(conjugate(pose.q), rel);
  let [x, y, z] = [head[0] - camera.tx, head[1] - camera.ty, head[2] - camera.tz];
  // desfaz yaw, pitch e roll da câmera
  let c = Math.cos(camera.yaw), s = Math.sin(camera.yaw);
  [x, z] = [c * x - s * z, s * x + c * z];
  c = Math.cos(camera.pitch); s = Math.sin(camera.pitch);
  [y, z] = [c * y + s * z, -s * y + c * z];
  c = Math.cos(camera.roll); s = Math.sin(camera.roll);
  [x, y] = [c * x + s * y, -s * x + c * y];
  if (z > -0.05) return null;
  const f = camera.focal * width;
  return [width / 2 + f * x / -z, height / 2 - f * y / -z];
}

/**
 * A partir dos 4 toques (a1, h1, h8, a8) devolve o tabuleiro, ou o motivo de recusar.
 */
export function boardFromTouches([a1, h1, h8, a8]) {
  const points = [a8, h8, h1, a1];
  const sides = points.map((p, i) => Math.hypot(...p.map((v, n) => points[(i + 1) % 4][n] - v)));
  const size = sides.reduce((a, b) => a + b) / 4;
  if (size < 0.15 || size > 0.8) return { reason: `O lado marcado deu ${Math.round(size * 100)} cm. Marque os 4 cantos das casas.` };
  if (sides.some((s) => Math.abs(s - size) > size * 0.2)) return { reason: 'Os 4 toques não formam um quadrado. Marque de novo, na ordem.' };
  const heights = points.map((p) => p[1]);
  const spread = Math.max(...heights) - Math.min(...heights);
  if (spread > 0.03) return { reason: `Os toques ficaram em alturas diferentes (${Math.round(spread * 100)} cm). Encoste a bolinha no tabuleiro em cada canto.` };
  const center = [0, 1, 2].map((n) => points.reduce((sum, p) => sum + p[n], 0) / 4);
  const right = [0, 1, 2].map((n) => (h8[n] - a8[n] + h1[n] - a1[n]) / 2);
  const back = [0, 1, 2].map((n) => (a1[n] - a8[n] + h1[n] - h8[n]) / 2); // de 8 para 1
  // Visto de cima, a8→h8→h1 gira no sentido horário; ao contrário, a ordem foi trocada.
  if (right[2] * back[0] - right[0] * back[2] > 0) return { reason: 'Cantos fora de ordem: a1, h1, h8, a8.' };
  return { board: { x: center[0], y: center[1], z: center[2], angle: Math.atan2(-right[2], right[0]), size } };
}

// Resolve A·d = b (A simétrica positiva) por eliminação de Gauss.
function solve(a, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let k = i + 1; k < n; k++) {
      const f = a[k][i] / a[i][i];
      for (let j = i; j < n; j++) a[k][j] -= f * a[i][j];
      b[k] -= f * b[i];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let v = b[i];
    for (let j = i + 1; j < n; j++) v -= a[i][j] * x[j];
    x[i] = v / a[i][i];
  }
  return x;
}

export function createCalibration({ board, camera, width, height }) {
  const touched = { ...board };
  const state = { board: { ...board }, camera: { ...CAMERA_PRIOR, ...camera }, width, height };
  let still = [], moving = [];
  let fitted = 0, dirty = 0, rms = null;

  function corners(pose, b = state.board, c = state.camera, w = state.width, h = state.height) {
    const out = boardCorners3D(b).map((p) => project(p, pose, c, w, h));
    return out.every(Boolean) ? out : null;
  }

  // Resíduos: pixels de todas as amostras e o quanto cada parâmetro se afastou do valor inicial.
  function residuals(params, samples) {
    const c = Object.fromEntries(CAMERA_KEYS.map((k, i) => [k, params[i]]));
    const b = Object.fromEntries(BOARD_KEYS.map((k, i) => [k, params[CAMERA_KEYS.length + i]]));
    const out = [];
    for (const sample of samples) {
      const found = corners(poseAt(sample.window, sample.t - c.latency * 1000), b, c, sample.width, sample.height);
      for (let i = 0; i < 4; i++) {
        for (let n = 0; n < 2; n++) {
          const r = found ? (found[i][n] - sample.corners[i][n]) / PIXEL_SIGMA : 30;
          // Perda de Huber: uma detecção errada não arrasta o ajuste.
          out.push(Math.abs(r) <= 3 ? r : Math.sign(r) * Math.sqrt(6 * Math.abs(r) - 9));
        }
      }
    }
    CAMERA_KEYS.forEach((k, i) => out.push((params[i] - CAMERA_PRIOR[k]) / CAMERA_SIGMA[k]));
    BOARD_KEYS.forEach((k, i) => out.push((params[CAMERA_KEYS.length + i] - touched[k]) / BOARD_SIGMA[k]));
    return out;
  }

  const cost = (r) => r.reduce((s, v) => s + v * v, 0);

  function fit(iterations = 6) {
    const samples = [...still, ...moving];
    if (samples.length < 6) return false;
    let params = [...CAMERA_KEYS.map((k) => state.camera[k]), ...BOARD_KEYS.map((k) => state.board[k])];
    let r = residuals(params, samples), lambda = 1e-2;
    for (let it = 0; it < iterations; it++) {
      const jacobian = params.map((p, i) => {
        const moved = [...params];
        moved[i] += 1e-4;
        return residuals(moved, samples).map((v, k) => (v - r[k]) / 1e-4);
      });
      const jtj = jacobian.map((a) => jacobian.map((b) => a.reduce((s, v, k) => s + v * b[k], 0)));
      const jtr = jacobian.map((a) => -a.reduce((s, v, k) => s + v * r[k], 0));
      for (let tries = 0; tries < 5; tries++) {
        const step = solve(jtj.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-9 : v))), [...jtr]);
        const next = params.map((v, i) => v + step[i]);
        const nr = residuals(next, samples);
        if (cost(nr) < cost(r)) {
          params = next;
          r = nr;
          lambda /= 5;
          break;
        }
        lambda *= 10;
      }
    }
    CAMERA_KEYS.forEach((k, i) => { state.camera[k] = params[i]; });
    BOARD_KEYS.forEach((k, i) => { state.board[k] = params[CAMERA_KEYS.length + i]; });
    const errors = samples.map((s) => error(s)).filter((e) => e !== null).sort((a, b) => a - b);
    rms = errors.length ? errors[Math.floor(errors.length / 2)] : null;
    fitted = samples.length;
    dirty = 0;
    return true;
  }

  // Erro médio dos 4 cantos de uma amostra, em fração de casa.
  function error(sample) {
    const found = corners(poseAt(sample.window, sample.t - state.camera.latency * 1000), state.board, state.camera, sample.width, sample.height);
    if (!found) return null;
    const square = Math.hypot(found[1][0] - found[0][0], found[1][1] - found[0][1]) / 8;
    return found.reduce((s, p, i) => s + Math.hypot(p[0] - sample.corners[i][0], p[1] - sample.corners[i][1]), 0) / 4 / square;
  }

  return {
    state,
    corners,
    fit,
    get samples() { return still.length + moving.length; },
    get fitted() { return fitted; },
    get pending() { return dirty; },
    /** Erro mediano do ajuste, em casas; null antes do primeiro. */
    get rms() { return rms; },
    /** Calibração boa o bastante para usar só a previsão quando as linhas não são achadas. */
    get trusted() { return rms !== null && fitted >= 12 && rms < 0.25; },

    /** sample: { t (ms), window (poses), corners (a8,h8,h1,a1 em pixels), width, height, speed } */
    add(sample) {
      const list = sample.speed < STILL_SPEED ? still : moving;
      const pose = poseAt(sample.window, sample.t - state.camera.latency * 1000);
      const near = list.findIndex((s) => Math.hypot(...s.pose.p.map((v, i) => v - pose.p[i])) < 0.03 && angleBetween(s.pose.q, pose.q) < 0.05);
      const entry = { ...sample, pose };
      if (near >= 0) {
        // Mesmo ponto de vista: só troca de vez em quando, para não refazer o ajuste à toa.
        if (sample.t - list[near].t < 3000) return false;
        list[near] = entry;
      } else list.push(entry);
      if (list.length > (list === still ? MAX_STILL : MAX_MOVING)) list.shift();
      dirty++;
      return true;
    },
  };
}
