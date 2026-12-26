// Liga a calibração ao vídeo: prevê onde o tabuleiro aparece em cada quadro, casa o que a Visão
// achou com o previsto, mede o erro e refina o ajuste. Sem dependência do navegador.
import { STILL_SPEED, createCalibration, createPoseBuffer } from './calibration.js';

const BLUR_SPEED = 1.0;    // rad/s (≈57°/s): acima disso o quadro sai borrado
const FIT_EVERY = 1500;    // ms entre ajustes
const FIT_SAMPLES = 5;     // amostras novas para valer um ajuste
const COVERED = 2;          // casas cobertas acima disto: há mão na frente
const AWAY_MS = 3000;      // tempo sem ver o tabuleiro que conta como "saiu e voltou"
const KEEP_ERRORS = 500;

const mean = (a, b) => a.reduce((s, p, i) => s + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / 4;
const square = (c) => Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 8;
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];

export function createTracking({ onFit } = {}) {
  const poses = createPoseBuffer();
  let calibration = null;
  let frames = new Map(); // frameId -> { t, width, height, predicted }
  let errors = { parado: [], movimento: [], volta: [] };
  let counts = { quadros: 0, linhas: 0, pose: 0, borrados: 0 };
  let lastSeen = 0, returning = 0, lastFit = 0;
  let recent = [];        // erros parados recentes, para notar que o tabuleiro foi mexido

  function predict(t, width, height) {
    const pose = calibration && poses.at(t - calibration.state.camera.latency * 1000);
    return pose ? calibration.corners(pose, undefined, undefined, width, height) : null;
  }

  return {
    poses,
    predict,
    get calibration() { return calibration; },
    get calibrated() { return calibration !== null; },

    /** Tabuleiro no referencial da âncora; `camera` é o ajuste salvo de uma sessão anterior. */
    start(board, camera) {
      calibration = createCalibration({ board, camera, width: 1280, height: 960 });
      frames = new Map();
      errors = { parado: [], movimento: [], volta: [] };
      counts = { quadros: 0, linhas: 0, pose: 0, borrados: 0 };
      recent = [];
      lastSeen = returning = 0;
    },

    stop() {
      calibration = null;
      poses.clear();
    },

    /** Chamar quando um quadro é enviado; devolve o BoardPrior, se houver previsão. */
    frame(frameId, t, width, height) {
      if (!calibration) return null;
      const predicted = predict(t, width, height);
      frames.set(frameId, { t, width, height, predicted });
      if (frames.size > 30) frames.delete(frames.keys().next().value);
      // Antes do ajuste a previsão pode errar uma casa: a Visão procura sozinha, sem ela.
      if (!predicted || !calibration.trusted) return null;
      return { type: 'boardPrior', frameId, t, corners: predicted, sigmaPx: Math.max(4, calibration.rms * square(predicted)) };
    },

    /** Recebe o BoardCorners da Visão e devolve o que deve ir ao Modelo e à tela. */
    corners(message) {
      const frame = frames.get(message.frameId);
      if (!calibration || !frame?.predicted) return { ...message, corners: null, oriented: false, stable: false };
      const { predicted, t, width, height } = frame;
      const at = t - calibration.state.camera.latency * 1000;
      const speed = poses.speed(at);
      const size = square(predicted);
      counts.quadros++;

      // A Visão não sabe o lado: das 4 voltas, vale a mais próxima do previsto.
      let best = null;
      if (message.corners) {
        for (let k = 0; k < 4; k++) {
          const turned = [0, 1, 2, 3].map((i) => message.corners[(i + k) % 4]);
          const distance = mean(turned, predicted);
          if (!best || distance < best.distance) best = { corners: turned, distance };
        }
        // Antes do ajuste a previsão pode errar mais de uma casa; depois, meia casa já é engano.
        if (best.distance > size * (calibration.trusted ? 0.8 : 2.5) || message.source === 'pose') best = null;
      }

      const blurred = speed > BLUR_SPEED;
      if (blurred) counts.borrados++;
      // O que a Visão recusa (mão na frente, borrão) não é lido, com a cabeça parada ou não.
      const rejected = message.stable === false || (message.occluded?.length ?? 0) > COVERED;
      const inside = predicted.every(([x, y]) => x > -size && y > -size && x < width + size && y < height + size);

      if (best) {
        counts.linhas++;
        const fraction = best.distance / size;
        if (lastSeen && t - lastSeen > AWAY_MS) returning = 10;
        lastSeen = t;
        if (!blurred && calibration.fitted) {
          const bucket = returning > 0 ? 'volta' : speed < STILL_SPEED ? 'parado' : 'movimento';
          errors[bucket].push({ fraction, px: best.distance });
          if (errors[bucket].length > KEEP_ERRORS) errors[bucket].shift();
          if (speed < STILL_SPEED) recent = [...recent.slice(-9), fraction];
          returning--;
        }
        if (!blurred) calibration.add({ t, window: poses.window(t), corners: best.corners, width, height, speed });
        if (calibration.pending >= FIT_SAMPLES && t - lastFit > FIT_EVERY) {
          lastFit = t;
          if (calibration.fit()) onFit?.();
        }
        return {
          ...message, corners: best.corners, oriented: true, source: 'lines', residualPx: best.distance,
          stable: !blurred && !rejected,
        };
      }

      // Sem as linhas: a previsão só serve depois de ajustada e com o tabuleiro inteiro à vista.
      const usable = calibration.trusted && inside && !blurred && !rejected;
      if (usable) counts.pose++;
      return {
        ...message, corners: calibration.trusted && inside ? predicted : null, oriented: calibration.trusted && inside,
        source: 'pose', residualPx: null, stable: usable,
      };
    },

    /** O tabuleiro parece ter saído do lugar: erro alto e estável com a cabeça parada. */
    get moved() {
      return !!calibration?.trusted && recent.length >= 10 && quantile(recent, 0.2) > 0.4;
    },

    /** Erro mediano em casas por situação, para a tela. */
    summary() {
      const out = {};
      for (const [name, list] of Object.entries(errors)) out[name] = list.length ? quantile(list.map((e) => e.fraction), 0.5) : null;
      return out;
    },

    report() {
      if (!calibration) return 'Sem calibração no AR.';
      const { board, camera } = calibration.state;
      const line = (name, list) => (list.length
        ? `${name}: mediana ${quantile(list.map((e) => e.fraction), 0.5).toFixed(3)} casa (${quantile(list.map((e) => e.px), 0.5).toFixed(1)} px), 90% até ${quantile(list.map((e) => e.fraction), 0.9).toFixed(3)} casa, ${list.length} medidas`
        : `${name}: sem medidas`);
      return [
        'Alinhamento: cantos previstos pela pose contra os achados pelas linhas',
        line('Cabeça parada', errors.parado),
        line('Cabeça em movimento', errors.movimento),
        line('Depois de desviar e voltar', errors.volta),
        `Quadros: ${counts.quadros}; com linhas ${counts.linhas}; só pela pose ${counts.pose}; borrados ${counts.borrados}`,
        `Ajuste: ${calibration.fitted} amostras, erro ${calibration.rms?.toFixed(3) ?? '-'} casa`,
        `Lado do tabuleiro: ${(board.size * 100).toFixed(1)} cm`,
        `Câmera: foco ${camera.focal.toFixed(3)}, posição ${[camera.tx, camera.ty, camera.tz].map((v) => (v * 100).toFixed(1)).join(' / ')} cm, inclinação ${(camera.pitch * 180 / Math.PI).toFixed(1)}°, atraso ${Math.round(camera.latency * 1000)} ms`,
      ].join('\n');
    },
  };
}
