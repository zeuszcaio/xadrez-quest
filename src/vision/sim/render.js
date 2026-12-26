// Quadros simulados: mesa, tabuleiro, marcadores, peças (cilindros com altura, que
// escondem o que está atrás), borrão de movimento, luz irregular e ruído.
// Unidade do mundo = 1 casa (~5 cm). Plano da mesa z = 0, z para cima.
import { AR } from '../vendor/aruco.js';
import { DICTIONARY, defaultLayout } from '../markers.js';
import { applyH, fitH } from '../homography.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dictionary = new AR.Dictionary(DICTIONARY);

export function scene({ seed = 1, pieces = 32, covered = [], layout = defaultLayout() } = {}) {
  const rand = rng(seed);
  const cells = Array.from({ length: 64 }, (_, i) => i);
  for (let i = 63; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [cells[i], cells[j]] = [cells[j], cells[i]]; }
  const list = cells.slice(0, pieces).map((c) => ({
    x: (c % 8) + 0.5 + (rand() - 0.5) * 0.2,
    y: ((c / 8) | 0) + 0.5 + (rand() - 0.5) * 0.2,
    r: 0.24 + rand() * 0.1,
    h: 0.8 + rand() * 0.9,
    v: rand() < 0.5 ? 35 : 205,
  }));
  const markers = Object.entries(layout).map(([id, quad]) => ({
    id: +id,
    toUnit: fitH(quad, [[0, 0], [1, 0], [1, 1], [0, 1]]),
    bits: dictionary.codeList[+id],
    covered: covered.includes(+id),
  }));
  return { pieces: list, markers };
}

function planeColor(s, x, y) {
  for (const m of s.markers) {
    const [u, v] = applyH(m.toUnit, [x, y]);
    if (u < -0.125 || u > 1.125 || v < -0.125 || v > 1.125) continue;
    if (m.covered) return 120; // mão ou objeto em cima
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return 225; // margem branca
    const c = (u * 8) | 0, r = (v * 8) | 0;
    if (c === 0 || c === 7 || r === 0 || r === 7) return 25;
    return m.bits[(r - 1) * 6 + (c - 1)] === '1' ? 225 : 25;
  }
  if (x >= 0 && x < 8 && y >= 0 && y < 8) return (((x | 0) + (y | 0)) & 1) ? 95 : 190;
  if (x > -0.3 && x < 8.3 && y > -0.3 && y < 8.3) return 70; // borda do tabuleiro
  return 140 + 18 * Math.sin(x * 2.3 + Math.sin(y * 1.7)) + 10 * Math.sin(y * 9.1 + x); // madeira
}

function trace(s, pieces, o, d) {
  let t = d[2] < 0 ? -o[2] / d[2] : Infinity;
  let v = t < Infinity ? planeColor(s, o[0] + t * d[0], o[1] + t * d[1]) : 90;
  for (const p of pieces) {
    const ox = o[0] - p.x, oy = o[1] - p.y;
    const a = d[0] * d[0] + d[1] * d[1], b = ox * d[0] + oy * d[1], c = ox * ox + oy * oy - p.r * p.r;
    const disc = b * b - a * c;
    if (disc < 0) continue;
    const side = (-b - Math.sqrt(disc)) / a;
    const z = o[2] + side * d[2];
    if (z >= 0 && z <= p.h && side < t) { t = side; v = p.v * (0.75 + 0.25 * Math.abs((ox + side * d[0]) / p.r)); }
    const top = (p.h - o[2]) / d[2];
    if (top > 0 && top < t && (ox + top * d[0]) ** 2 + (oy + top * d[1]) ** 2 <= p.r * p.r) { t = top; v = p.v * 1.1; }
  }
  return v;
}

/** Câmera em `eye` olhando para `target`, com guinada/arfagem extras em radianos. */
export function camera({ width = 1280, height = 960, hfov = 73, eye = [4, 14.5, 10], target = [4, 4.6, 0], yaw = 0, pitch = 0, roll = 0 }) {
  const f = width / 2 / Math.tan((hfov * Math.PI) / 360);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let fw = norm(sub(target, eye));
  const az = Math.atan2(fw[1], fw[0]) + yaw, el = Math.asin(fw[2]) + pitch;
  fw = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  // (x para h, y para as brancas, z para cima) é um sistema canhoto: daí a ordem dos produtos.
  let right = norm(cross([0, 0, 1], fw));
  let down = cross(right, fw);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  [right, down] = [right.map((v, i) => v * cr + down[i] * sr), down.map((v, i) => v * cr - right[i] * sr)];
  return {
    width, height, eye,
    ray: (x, y) => { const a = (x - width / 2) / f, b = (y - height / 2) / f; return [0, 1, 2].map((i) => fw[i] + a * right[i] + b * down[i]); },
    project: (p) => {
      const q = sub(p, eye);
      const dot = (a) => q[0] * a[0] + q[1] * a[1] + q[2] * a[2];
      return [width / 2 + (f * dot(right)) / dot(fw), height / 2 + (f * dot(down)) / dot(fw)];
    },
  };
}

/**
 * @param poses parâmetros de camera() ao longo da exposição (1 = sem borrão)
 * @returns {{width,height,data,truth}} `truth` = cantos verdadeiros no meio da exposição
 */
export function render(s, poses, { light = 'clara', seed = 7 } = {}) {
  const rand = rng(seed);
  const cams = poses.map(camera);
  const { width, height } = cams[0];
  const data = new Uint8ClampedArray(width * height * 4);
  const [gain, ramp, noise] = light === 'clara' ? [1, 0.15, 3] : [0.55, 0.45, 7];
  const samples = Math.max(cams.length, 2);
  // Grade de blocos de 32 px com as peças que podem aparecer em cada um.
  const B = 32, bw = Math.ceil(width / B), bh = Math.ceil(height / B);
  const bins = Array.from({ length: bw * bh }, () => new Set());
  for (const c of cams) for (const p of s.pieces) {
    const q = [];
    for (const dx of [-p.r, p.r]) for (const dy of [-p.r, p.r]) for (const z of [0, p.h]) q.push(c.project([p.x + dx, p.y + dy, z]));
    const lo = (i) => Math.max(0, Math.floor((Math.min(...q.map((v) => v[i])) - 2) / B));
    const hi = (i, n) => Math.min(n - 1, Math.floor((Math.max(...q.map((v) => v[i])) + 2) / B));
    for (let by = lo(1); by <= hi(1, bh); by++) for (let bx = lo(0); bx <= hi(0, bw); bx++) bins[by * bw + bx].add(p);
  }
  const lists = bins.map((set) => [...set]);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let v = 0;
    for (let k = 0; k < samples; k++) {
      const c = cams[(k * cams.length / samples) | 0];
      v += trace(s, lists[((y / B) | 0) * bw + ((x / B) | 0)], c.eye, c.ray(x + ((k + 0.5) / samples), y + ((k * 0.618 + 0.3) % 1)));
    }
    const i = (y * width + x) * 4;
    const n = (rand() + rand() - 1) * noise * 2;
    data[i] = data[i + 1] = data[i + 2] = (v / samples) * gain * (1 - ramp * (x / width)) + n;
    data[i + 3] = 255;
  }
  const mid = cams[cams.length >> 1];
  const truth = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([x, y]) => mid.project([x, y, 0]));
  return { width, height, data, truth };
}

/** Poses durante uma exposição, girando a cabeça a `degPerSec`. */
export function exposure(base, degPerSec, direction = 0, exposureMs = 16, steps = 6) {
  if (!degPerSec) return [base];
  const total = (degPerSec * exposureMs / 1000) * Math.PI / 180;
  return Array.from({ length: steps }, (_, k) => {
    const a = total * (k / (steps - 1) - 0.5);
    return { ...base, yaw: (base.yaw || 0) + a * Math.cos(direction), pitch: (base.pitch || 0) + a * Math.sin(direction) };
  });
}

/** Erro do pior canto, em fração do lado de uma casa. */
export function cornerError(found, truth) {
  const side = [0, 1, 2, 3].reduce((s, i) => s + Math.hypot(truth[i][0] - truth[(i + 1) % 4][0], truth[i][1] - truth[(i + 1) % 4][1]), 0) / 32;
  return Math.max(...truth.map((p, i) => Math.hypot(p[0] - found[i][0], p[1] - found[i][1]))) / side;
}
