// O que a Visão recusa continua recusado depois de calibrado, com a cabeça parada ou não.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracking } from '../tracking.js';

function run(extra, turn = 0) {
  const tracking = createTracking();
  tracking.start({ x: 0, y: 0, z: 0, angle: 0, size: 0.36 });
  // Cabeça acima e atrás do tabuleiro, olhando para baixo; `turn` em rad/s.
  for (let t = 0; t <= 1000; t += 10) {
    const pitch = -0.9 / 2, yaw = (turn * (t - 700)) / 2000;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    tracking.poses.add(t, [0, 0.45, 0.36], [cy * sp, sy * cp, -sy * sp, cy * cp]);
  }
  tracking.frame(1, 800, 1280, 960);
  const corners = tracking.predict(800, 1280, 960);
  return tracking.corners({ type: 'boardCorners', frameId: 1, t: 800, corners, stable: true, source: 'lines', ...extra });
}

test('leitura com a cabeça em movimento normal é aproveitada', () => {
  assert.equal(run({}, 0.4).stable, true);
});

test('o que a Visão recusa é descartado também com a cabeça em movimento', () => {
  assert.equal(run({ stable: false }, 0.4).stable, false);
  // Casas cobertas passam adiante, para o Modelo mandá-las sem peso.
  assert.deepEqual(run({ occluded: ['e2'] }, 0.4).occluded, ['e2']);
});

test('quadro muito borrado é descartado', () => {
  assert.equal(run({}, 1.5).stable, false);
});

test('a imagem manda: linhas longe do previsto são lidas e a previsão sozinha nunca', () => {
  const far = (corners) => corners.map(([x, y]) => [x + 90, y + 60]);
  const tracking = createTracking();
  tracking.start({ x: 0, y: 0, z: 0, angle: 0, size: 0.36 });
  for (let t = 0; t <= 1000; t += 10) tracking.poses.add(t, [0, 0.45, 0.36], [Math.sin(-0.45), 0, 0, Math.cos(-0.45)]);
  tracking.frame(1, 800, 1280, 960);
  const corners = far(tracking.predict(800, 1280, 960));
  const read = tracking.corners({ frameId: 1, t: 800, corners, stable: true, source: 'lines' });
  assert.deepEqual(read.corners, corners);
  assert.equal(read.stable, true);
  tracking.frame(2, 900, 1280, 960);
  assert.equal(tracking.corners({ frameId: 2, t: 900, corners, stable: true, source: 'pose' }).stable, false);
  tracking.nudge(-0.004);
  assert.equal(tracking.board.y, -0.004);
});

test('cada quadro calibrado leva o ângulo e a direção da altura das peças', () => {
  const { view } = run({});
  assert.ok(Math.abs(view.azimuth) < 0.01);
  assert.ok(view.elevation > 30 && view.elevation < 70);
  assert.equal(view.up.length, 4);
  for (const [, dy] of view.up) assert.ok(dy < 0);
});
