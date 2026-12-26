// node src/vision/sim/compare.js  -> tabela comparando marcadores e linhas.
import { scene, render, exposure, cornerError, rng } from './render.js';
import { createMarkerLocator, defaultLayout } from '../markers.js';
import { createBoardLocator } from '../locator.js';
import { createLineTracker } from '../lines.js';
import { toGray } from '../image.js';

const OK = 0.2; // pior canto a menos de 0,2 casa (1 cm em casas de 5 cm)
const N = Number(process.env.N || 20);
const pct = (v, n) => `${Math.round((100 * v) / n)}%`;
const median = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : NaN);

function tally() {
  const t = { n: 0, ok: 0, wrong: 0, none: 0, err: [], ms: [], worst: 0 };
  t.add = (res, truth, ms) => {
    t.n++; t.ms.push(ms);
    if (!res) return t.none++;
    const e = cornerError(res.corners, truth);
    t.worst = Math.max(t.worst, e);
    if (e <= OK) { t.ok++; t.err.push(e); } else t.wrong++;
  };
  t.row = (label) => `| ${label} | ${pct(t.ok, t.n)} | ${pct(t.wrong, t.n)} | ${pct(t.none, t.n)} | ${median(t.err).toFixed(3)} | ${median(t.ms).toFixed(0)} | ${t.worst.toFixed(2)} |`;
  return t;
}

const timed = (fn) => { const a = performance.now(); const r = fn(); return [r, performance.now() - a]; };
const pose = (rand, width) => ({
  width, height: (width * 3) / 4,
  eye: [4 + (rand() - 0.5) * 5, 14 + rand() * 3, 8.5 + rand() * 4],
  target: [4 + (rand() - 0.5), 4.3 + rand(), 0],
  roll: (rand() - 0.5) * 0.25,
});
const header = '| cenário | certo | errado | não achou | erro mediano (casas) | ms | pior erro (casas) |\n|---|---|---|---|---|---|---|';

function markerTable(width, speeds, size = 1.2) {
  const layout = defaultLayout({ size });
  console.log(`\n### Marcadores de ${size * 50} mm, quadro a quadro, ${width}x${(width * 3) / 4} (${N} quadros por linha)\n${header}`);
  for (const speed of speeds) for (const light of ['clara', 'fraca']) {
    const rand = rng(100 + speed), loc = createMarkerLocator({ layout }), t = tally();
    for (let k = 0; k < N; k++) {
      const img = render(scene({ layout, seed: k + 1, pieces: 32 - (k % 3) * 8 }), exposure(pose(rand, width), speed, rand() * 6.3), { light, seed: k });
      const [res, ms] = timed(() => loc.locate(img));
      t.add(res, img.truth, ms);
    }
    console.log(t.row(`cabeça ${speed}°/s, luz ${light}`));
  }
}

function coveredTable() {
  console.log(`\n### Marcadores cobertos, 1280x960, 30°/s\n${header}`);
  for (const covered of [[2], [2, 3], [1, 2, 3]]) {
    const rand = rng(5), loc = createMarkerLocator({ layout: defaultLayout() }), t = tally();
    for (let k = 0; k < N; k++) {
      const img = render(scene({ seed: k + 1, covered }), exposure(pose(rand, 1280), 30, rand() * 6.3), { seed: k });
      const [res, ms] = timed(() => loc.locate(img));
      t.add(res, img.truth, ms);
    }
    console.log(t.row(`${covered.length} coberto(s)`));
  }
}

// Linhas: sequência a 15 leituras por segundo, iniciada com os cantos verdadeiros.
function lineTable() {
  console.log(`\n### Sem marcadores (linhas), sequências de ${2 * N} quadros a 15 por segundo, 1280x960\n${header}`);
  for (const [label, peak, pieces] of [
    ['cabeça parada, 32 peças', 0, 32], ['pico 30°/s, 32 peças', 30, 32], ['pico 90°/s, 32 peças', 90, 32],
    ['pico 30°/s, 16 peças', 30, 16], ['pico 90°/s, 16 peças', 90, 16],
  ]) {
    const s = scene({ seed: 3, pieces }), tr = createLineTracker(), t = tally();
    const hz = 0.5, amp = (peak / (2 * Math.PI * hz)) * Math.PI / 180;
    for (let k = 0; k <= 2 * N; k++) {
      const time = k / 15, speed = Math.abs(peak * Math.cos(2 * Math.PI * hz * time));
      const base = { yaw: amp * Math.sin(2 * Math.PI * hz * time), pitch: 0.15 * amp * Math.sin(4 * Math.PI * hz * time) };
      const img = render(s, exposure(base, speed), { seed: k });
      const gray = toGray(img);
      if (!k) { tr.init(gray, img.truth); continue; }
      const [res, ms] = timed(() => tr.track(gray));
      t.add(res, img.truth, ms);
    }
    console.log(t.row(label));
  }
  // Olhar para o lado e voltar: o caso "levantei e voltei".
  const s = scene({ seed: 3, pieces: 32 }), tr = createLineTracker(), t = tally();
  const first = render(s, [{}]);
  tr.init(toGray(first), first.truth);
  tr.track(toGray(render(s, [{ yaw: 1.4 }])));
  for (let k = 0; k < N; k++) {
    const img = render(s, [{ eye: [4.8, 14.9, 10.6], yaw: 0.1 }], { seed: k });
    const [res, ms] = timed(() => tr.track(toGray(img)));
    t.add(res, img.truth, ms);
  }
  console.log(t.row('olhou para longe e voltou um pouco deslocado'));
}

// O que o módulo entrega de fato: marcadores + linhas, numa sequência com movimento.
function combinedTable() {
  console.log(`\n### Marcadores + linhas (o módulo), sequências de ${2 * N} quadros a 15 por segundo, 1280x960\n${header}`);
  for (const [label, peak, covered] of [
    ['pico 30°/s', 30, []], ['pico 90°/s', 90, []], ['pico 180°/s', 180, []], ['pico 90°/s, 2 marcadores cobertos', 90, [2, 3]],
    ['pico 90°/s, 4 cobertos após a calibração', 90, [0, 1, 2, 3]],
  ]) {
    const layout = defaultLayout();
    const s = scene({ seed: 3, covered }), loc = createBoardLocator({ layout }), t = tally();
    const hz = 0.5, amp = (peak / (2 * Math.PI * hz)) * Math.PI / 180;
    for (let k = 0; k <= 2 * N; k++) {
      const time = k / 15, speed = Math.abs(peak * Math.cos(2 * Math.PI * hz * time));
      const base = { yaw: amp * Math.sin(2 * Math.PI * hz * time), pitch: 0.15 * amp * Math.sin(4 * Math.PI * hz * time) };
      const img = render(s, exposure(base, speed), { seed: k });
      if (!k) { loc.command({ name: 'setCorners', corners: img.truth }); loc.locate(k, 0, img); continue; }
      const [res, ms] = timed(() => loc.locate(k, 0, img));
      t.add(res.corners && res, img.truth, ms);
    }
    console.log(t.row(label));
  }
  // Levantar e voltar: tabuleiro fora da vista e depois visto de outra posição.
  for (const [label, covered] of [['saiu da vista e voltou, com marcadores', []], ['saiu da vista e voltou, sem marcadores', [0, 1, 2, 3]]]) {
    const layout = defaultLayout(), s = scene({ seed: 3, covered }), loc = createBoardLocator({ layout }), t = tally();
    const first = render(s, [{}]);
    loc.command({ name: 'setCorners', corners: first.truth });
    loc.locate(0, 0, first);
    const away = render(s, [{ yaw: 1.4 }]);
    for (let k = 0; k < 8; k++) loc.locate(k + 1, 0, away);
    for (let k = 0; k < N; k++) {
      const img = render(s, [{ eye: [6.5, 15.5, 11.5], yaw: 0.05 }], { seed: k });
      const [res, ms] = timed(() => loc.locate(100 + k, 0, img));
      t.add(res.corners && res, img.truth, ms);
    }
    console.log(t.row(label));
  }
}

const parts = {
  conjunto: combinedTable,
  pequenos: () => markerTable(1280, [0, 15, 30], 0.64),
  alta: () => markerTable(1280, [0, 15, 30, 90]),
  baixa: () => markerTable(640, [0, 15, 30]),
  cobertos: coveredTable,
  linhas: lineTable,
};
const chosen = process.argv.slice(2);
for (const name of chosen.length ? chosen : Object.keys(parts)) parts[name]();
