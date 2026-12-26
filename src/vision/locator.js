// Frame -> BoardCorners (interfaces v4.1). Marcadores primeiro; sem eles, acompanha as linhas.
import { createMarkerLocator } from './markers.js';
import { createLineTracker, edgeScore } from './lines.js';
import { fitH, BOARD_CORNERS } from './homography.js';
import { findBoard } from './finder.js';
import { createStability } from './stability.js';
import { toGray } from './image.js';

const HISTORY = 90; // quadros cujos cantos ainda podem ser citados por setWhiteSide

/** Gira os cantos para a8, h8, h1, a1, sabendo que o lado `k` é o das brancas (h1 -> a1). */
export function orientByWhiteSide(corners, k) {
  return [2, 3, 0, 1].map((i) => corners[(k + i) % 4]);
}

// Maior distância entre cantos correspondentes, em casas.
function apart(a, b) {
  const side = Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) / 8;
  return Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]))) / side;
}

const LOST = 4;   // quadros sem acompanhar antes de procurar de novo na imagem inteira

export function createBoardLocator(options = {}) {
  const markers = createMarkerLocator(options);
  let tracker = createLineTracker();
  const history = new Map();
  const stability = createStability();
  let pending = null, last = null, oriented = false, turn = null;

  function reset() {
    tracker = createLineTracker();
    history.clear();
    stability.reset();
    pending = last = turn = null;
    oriented = false;
  }

  // Procura na imagem toda. Se o tabuleiro está onde estava, mantém o lado das brancas.
  function search(gray) {
    const found = findBoard(gray);
    if (!found) return null;
    let corners = found, known = false;
    if (last && oriented) {
      const options = [0, 2].map((k) => [0, 1, 2, 3].map((i) => found[(i + k) % 4]));
      const same = options.find((c) => apart(c, last) < 1);
      if (same) { corners = same; known = true; }
    }
    tracker = createLineTracker();
    tracker.init(gray, corners);
    oriented = known;
    return corners;
  }

  return {
    markers,
    /** name: setCorners | setWhiteSide | recalibrate (os outros comandos são de outros módulos). */
    command(cmd) {
      if (cmd.name === 'setCorners') pending = cmd.corners;
      else if (cmd.name === 'setWhiteSide') {
        if (history.has(cmd.frameId)) turn = { frameId: cmd.frameId, edge: cmd.whiteEdge };
      } else if (cmd.name === 'recalibrate' && cmd.target !== 'ar') {
        markers.reset();
        reset();
      }
    },
    locate(frameId, t, imageData) {
      const out = (corners, confidence, source) => {
        if (corners) {
          last = corners;
          history.set(frameId, corners);
          if (history.size > HISTORY) history.delete(history.keys().next().value);
        }
        const stable = stability.update(gray, corners);
        return { type: 'boardCorners', frameId, t, corners, oriented: !!corners && oriented, stable, confidence, source };
      };
      const gray = toGray(imageData);
      if (pending) {
        const corners = pending;
        pending = turn = null;
        markers.learnLayout(imageData, corners);
        tracker.init(gray, corners);
        oriented = true;
        return out(corners, 1, 'manual');
      }
      // O lado das brancas vale sobre os cantos que estão sendo acompanhados.
      if (turn && last) {
        // O lado foi indicado sobre um quadro anterior: acha o mesmo canto nos cantos atuais.
        const target = orientByWhiteSide(history.get(turn.frameId) ?? last, turn.edge);
        const options = [0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((i) => last[(i + k) % 4]));
        const chosen = options.reduce((a, b) => (apart(b, target) < apart(a, target) ? b : a));
        turn = null;
        // a8 tem de ser casa clara; um lado a 90° do certo é ignorado.
        if (edgeScore(gray, fitH(BOARD_CORNERS, chosen)) >= 0.5) {
          last = chosen;
          tracker.init(gray, chosen);
          oriented = true;
        }
      }
      const m = markers.locate(imageData, gray);
      const trusted = m && markers.calibrated;
      if (trusted && m.markers >= 3) {
        tracker.init(gray, m.corners);
        oriented = true;
        return out(m.corners, m.confidence, 'markers');
      }
      const l = tracker.track(gray);
      if (l && !(trusted && apart(l.corners, m.corners) > 0.5)) return out(l.corners, l.confidence * 0.9, 'lines');
      // 2 marcadores sozinhos podem errar por mais de uma casa: só valem se a grade confirmar.
      if (trusted) {
        const check = createLineTracker();
        check.init(gray, m.corners);
        const c = check.track(gray);
        if (c && apart(c.corners, m.corners) <= 0.5) {
          tracker = check;
          oriented = true;
          return out(c.corners, c.confidence * 0.9, 'markers');
        }
      }
      if (!tracker.active || tracker.misses >= LOST) {
        const found = search(gray);
        if (found) return out(found, 0.6, 'lines');
      }
      // Antes da calibração o layout dos marcadores é um chute: sai com confiança baixa.
      if (m && !markers.calibrated) { oriented = true; return out(m.corners, m.confidence, 'markers'); }
      // Perdido: não adivinha, devolve null.
      return out(null, 0, 'markers');
    },
  };
}
