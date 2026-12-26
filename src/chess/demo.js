import { PANEL_HEIGHT, PANEL_WIDTH, createChess } from './index.js';
import { START, reading } from './mock.js';

const canvas = document.getElementById('painel');
const log = document.getElementById('mensagens');
const chess = createChess({
  canvas,
  onMessage: (m) => { log.textContent = `${JSON.stringify(m)}\n${log.textContent}`.slice(0, 3000); },
});
const scenes = {
  inicio: [START],
  e4: ['rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR'],
  mate: ['r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR'],
  duvida: [START, { override: { g1: ['B', 0.4] } }],
};
let scene = scenes.inicio;
let frameId = 0;
setInterval(() => {
  frameId++;
  chess.handle(reading(scene[0], { ...scene[1], frameId, t: performance.now() }));
}, 100);

document.querySelectorAll('[data-cena]').forEach((b) => b.addEventListener('click', () => {
  scene = scenes[b.dataset.cena];
}));
document.getElementById('nova').addEventListener('click', () => chess.reset());
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  chess.select((e.clientX - r.left) * PANEL_WIDTH / r.width, (e.clientY - r.top) * PANEL_HEIGHT / r.height);
});
window.chess = chess;
