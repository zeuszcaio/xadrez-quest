// Estado do modo partida: calibra na posição conhecida e junta a calibração com o
// classificador treinado. O classificador pesa mais: sozinha, a calibração erra muito quando a
// cabeça muda de lugar.
import { calibrate, predictColors, samplePixels } from './color.js';

const CALIBRATION_FRAMES = 3;
const MAX_WRONG_ON_CALIBRATION = 3;
const MAX_CHANGED = 8; // dois lances; acima disso há algo na frente
const MAX_ATTEMPTS = 3; // sem calibração depois disso, segue só com o classificador
const OWN_WEIGHT = 0.4;

export function fenColors(fen) {
  return [...fen.split(' ')[0].replaceAll('/', '')].flatMap((ch) => (
    /\d/.test(ch) ? Array(Number(ch)).fill(0) : [ch === ch.toUpperCase() ? 1 : 2]
  ));
}

const argmax3 = (p, s) => {
  let best = 0;
  for (let c = 1; c < 3; c++) if (p[s * 3 + c] > p[s * 3 + best]) best = c;
  return best;
};
const differences = (probs, colors) => colors.filter((c, s) => argmax3(probs, s) !== c).length;

export function createColorReader() {
  let expected = null; // cores da última posição confirmada
  let calibration = null;
  let pending = [];
  let attempts = 0;
  let ready = false;

  return {
    position(message) {
      if (message.mode !== 'game' || message.status !== 'confirmed') return;
      if (message.history?.length === 0) {
        calibration = null; // partida nova
        pending = [];
        attempts = 0;
        ready = false;
      }
      expected = fenColors(message.fen);
    },

    get calibrated() { return ready; },

    /**
     * @param {Uint8ClampedArray} rgba
     * @param {Float32Array} net probabilidades [64, 3] do classificador
     * @returns {Float32Array|null} null = descartar (calibrando ou tabuleiro coberto)
     */
    read(rgba, width, height, corners, net) {
      if (!expected) return null;
      const samples = samplePixels(rgba, width, height, corners);
      if (!ready) {
        // Só entra quadro em que o classificador concorda, no geral, com a posição conhecida.
        if (differences(net, expected) > MAX_CHANGED) return null;
        pending.push(samples);
        if (pending.length < CALIBRATION_FRAMES) return null;
        const candidate = calibrate(pending, expected);
        pending = [];
        attempts++;
        if (candidate && differences(predictColors(samples, candidate), expected) <= MAX_WRONG_ON_CALIBRATION) {
          calibration = candidate;
        }
        ready = calibration !== null || attempts >= MAX_ATTEMPTS;
        if (!ready) return null;
      }
      const own = calibration && predictColors(samples, calibration);
      const probs = own ? net.map((v, i) => v * (1 - OWN_WEIGHT) + own[i] * OWN_WEIGHT) : Float32Array.from(net);
      return differences(probs, expected) > MAX_CHANGED ? null : probs;
    },
  };
}
