// `stable` do BoardCorners (interfaces v4.1): false com o tabuleiro em movimento ou
// com mão na frente, para o Modelo não ler esse quadro.
import { applyH, fitH, BOARD_CORNERS } from './homography.js';
import { sample } from './image.js';
import { edgeScore } from './lines.js';

const MOVE = 0.12;   // casas que um canto pode andar entre dois quadros
const CHANGE = 22;   // níveis de cinza que uma casa pode mudar entre dois quadros
const HIDDEN = 0.07; // queda na fração de casas com a cor esperada (≈ 5 casas)
const QUIET = 2;     // quadros parados seguidos antes de confiar
const MOVED = 4;     // casas que um lance muda, no máximo (roque)
const PATIENCE = 30; // parado por tanto tempo, o que mudou passa a ser a nova referência

// Quantas casas mudaram, descontada a variação geral de exposição.
function changed(a, b) {
  const diff = Array.from(a, (v, i) => v - b[i]);
  const exposure = diff.slice().sort((x, y) => x - y)[32];
  return diff.filter((d) => Math.abs(d - exposure) >= CHANGE).length;
}

export function createStability() {
  let prev = null, quiet = 0, best = 0, trusted = null;

  return {
    reset() { prev = null; quiet = 0; best = 0; trusted = null; },
    update(gray, corners) {
      const h = corners && fitH(BOARD_CORNERS, corners);
      if (!h) { prev = null; quiet = 0; return false; }
      // 9 amostras por casa, em coordenadas do tabuleiro: o movimento da cabeça já sai na conta.
      const cells = new Float32Array(64);
      for (let c = 0; c < 64; c++) {
        for (const u of [0.25, 0.5, 0.75]) for (const v of [0.25, 0.5, 0.75]) {
          cells[c] += sample(gray, ...applyH(h, [(c % 8) + u, (c >> 3) + v])) / 9;
        }
      }
      const visible = edgeScore(gray, h, true).total;
      let still = false;
      if (prev) {
        const side = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]) / 8;
        const moved = Math.max(...corners.map((p, i) => Math.hypot(p[0] - prev.corners[i][0], p[1] - prev.corners[i][1])));
        still = moved < MOVE * side && changed(cells, prev.cells) === 0;
      }
      prev = { corners, cells };
      best = Math.max(visible, best - 0.002); // peças mudam de casa: a referência cede devagar
      quiet = still && visible >= best - HIDDEN ? quiet + 1 : 0;
      // Mais casas diferentes da última leitura boa do que um lance explica: há algo na frente.
      const covered = trusted && changed(cells, trusted) > MOVED && quiet < PATIENCE;
      const stable = quiet >= QUIET && !covered;
      if (stable) trusted = cells;
      return stable;
    },
  };
}
