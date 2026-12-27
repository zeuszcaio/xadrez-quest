import { PANEL_HEIGHT, PANEL_WIDTH, createChess } from './index.js';
import { START, colorReading } from './mock.js';

const canvas = document.getElementById('painel');
const log = document.getElementById('mensagens');
const chess = createChess({
  canvas,
  onMessage: (m) => { log.textContent = `${JSON.stringify(m)}\n${log.textContent}`.slice(0, 3000); },
});
// Each scene is what the camera "sees"; game mode deduces the moves between them.
const scenes = {
  inicio: START,
  e4: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
  e5: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR',
  cf3: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R',
  mao: 'rnbqkbnr/pppppppp/8/8/8/8/PPPP1PPP/RNBQKBNR',
};
let scene = scenes.inicio;
let frameId = 0;
setInterval(() => {
  frameId++;
  chess.handle(colorReading(scene, { frameId, t: performance.now() }));
}, 100);

document.querySelectorAll('[data-cena]').forEach((b) => b.addEventListener('click', () => {
  scene = scenes[b.dataset.cena];
}));
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  chess.select((e.clientX - r.left) * PANEL_WIDTH / r.width, (e.clientY - r.top) * PANEL_HEIGHT / r.height);
});
window.chess = chess;
