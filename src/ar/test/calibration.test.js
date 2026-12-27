// Simulated headset: the "true" camera differs from the initial value and taps have hand error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_PRIOR, boardCorners3D, boardFromTouches, createCalibration, createPoseBuffer, project, squarePoint } from '../calibration.js';

let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const noise = (s) => s * (random() + random() + random() - 1.5) * 2;

const TRUE_BOARD = { x: 0.02, y: 0.74, z: -0.45, angle: 0.2, size: 0.34 };
const TRUE_CAMERA = { focal: 0.70, tx: 0.03, ty: -0.02, tz: -0.07, pitch: -0.14, yaw: 0.02, roll: 0.01, latency: 0.13 };
const W = 1280, H = 960;

// Head at `p` looking at the board, with a deviation.
function lookAt(p, target, dyaw = 0, dpitch = 0) {
  const d = target.map((v, i) => v - p[i]);
  const yaw = Math.atan2(-d[0], -d[2]) + dyaw, pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])) + dpitch;
  const [cy, sy, cp, sp] = [Math.cos(yaw / 2), Math.sin(yaw / 2), Math.cos(pitch / 2), Math.sin(pitch / 2)];
  return [cy * sp, sy * cp, -sy * sp, cy * cp];
}

// A head that really moves: back and forth with rotation up to ~40°/s.
const motion = (t) => {
  const s = t / 1000;
  const p = [0.18 * Math.sin(s * 0.7), 1.18 + 0.08 * Math.sin(s * 0.45), 0.02 + 0.08 * Math.cos(s * 0.9)];
  return { p, q: lookAt(p, [0.02, 0.74, -0.45], 0.22 * Math.sin(s * 2.3), 0.1 * Math.sin(s * 1.7)) };
};

function detected(t, pixels = 1.5) {
  const pose = motion(t - TRUE_CAMERA.latency * 1000);
  return boardCorners3D(TRUE_BOARD).map((c) => project(c, pose, TRUE_CAMERA, W, H).map((v) => v + noise(pixels)));
}

test('toques em ordem dão o tabuleiro; ordem trocada é recusada', () => {
  const [a8, h8, h1, a1] = boardCorners3D(TRUE_BOARD);
  const { board } = boardFromTouches([a1, h1, h8, a8]);
  for (const k of Object.keys(TRUE_BOARD)) assert.ok(Math.abs(board[k] - TRUE_BOARD[k]) < 1e-6, k);
  assert.ok(boardFromTouches([h1, a1, a8, h8]).reason);
  assert.ok(boardFromTouches([a1, h1, a8, h8]).reason);
});

test('ajuste com a cabeça em movimento prevê os cantos a menos de 0,1 casa', () => {
  const touches = boardCorners3D(TRUE_BOARD).map((c) => c.map((v) => v + noise(0.008)));
  const { board } = boardFromTouches([touches[3], touches[2], touches[1], touches[0]]);
  const calibration = createCalibration({ board, width: W, height: H });
  const poses = createPoseBuffer();
  const errors = [];
  const before = createCalibration({ board, width: W, height: H });
  const square = (c) => Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 8;
  const measure = (cal, t) => {
    const found = cal.corners(poses.at(t - cal.state.camera.latency * 1000));
    const truth = detected(t, 0);
    return found.reduce((s, p, i) => s + Math.hypot(p[0] - truth[i][0], p[1] - truth[i][1]), 0) / 4 / square(truth);
  };
  const initial = [];
  for (let t = 0; t < 40000; t += 14) {
    poses.add(t, motion(t).p, motion(t).q);
    if (t < 1000 || t % 210 !== 0) continue;
    if (t < 30000) {
      calibration.add({ t, window: poses.window(t), corners: detected(t), width: W, height: H, speed: poses.speed(t - 100) });
      if (calibration.pending >= 10) calibration.fit();
    } else {
      errors.push(measure(calibration, t));
      initial.push(measure(before, t));
    }
  }
  const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`erro mediano: antes ${median(initial).toFixed(2)} casa, depois ${median(errors).toFixed(3)}; pior ${Math.max(...errors).toFixed(3)}; atraso ${calibration.state.camera.latency.toFixed(3)} s; foco ${calibration.state.camera.focal.toFixed(3)}`);
  assert.ok(median(errors) < 0.1);
  assert.ok(Math.abs(calibration.state.camera.latency - TRUE_CAMERA.latency) < 0.02);
  assert.ok(calibration.trusted);
});

test('valores iniciais', () => assert.equal(CAMERA_PRIOR.latency, 0.1));

test('casas sobre o tabuleiro calibrado: a1 perto do canto a1 e h8 perto do h8', () => {
  const corners = boardCorners3D(TRUE_BOARD);
  const [, h8, , a1] = corners;
  const half = (TRUE_BOARD.size / 16) * Math.SQRT2;
  const near = (p, q) => assert.ok(Math.abs(Math.hypot(...p.map((v, i) => v - q[i])) - half) < 1e-9);
  near(squarePoint(corners, 0.5, 0.5), a1);
  near(squarePoint(corners, 7.5, 7.5), h8);
});
