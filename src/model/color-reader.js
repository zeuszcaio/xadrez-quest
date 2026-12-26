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

const MIN_SIDE_MATCH = 64 - MAX_CHANGED; // casas iguais na melhor rotação
const MIN_SIDE_MARGIN = 6; // vantagem sobre a segunda melhor

/** Cantos em a8, h8, h1, a1 se as brancas estiverem no lado corners[k]..corners[k+1]. */
export const orientCorners = (corners, k) => [2, 3, 0, 1].map((i) => corners[(k + i) % 4]);

/** Reindexa 64 valores lidos com orientCorners(c, 0) para orientCorners(c, k). */
export function rotateToEdge(values, k) {
  let out = values;
  for (let turn = 0; turn < k; turn++) {
    const from = out;
    out = from.map((_, s) => from[(s % 8) * 8 + (7 - Math.floor(s / 8))]);
  }
  return out;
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
  let stale = false; // posição voltou ao começo: recalibrar quando um quadro bater inteiro

  const restart = () => { pending = []; attempts = 0; };

  return {
    position(message) {
      const start = message.history?.length === 0;
      // A posição inicial vale mesmo antes de o Xadrez confirmar (ele pode ainda não ter visto).
      if (message.mode !== 'game' || (message.status !== 'confirmed' && !start)) return;
      expected = fenColors(message.fen);
      if (!start) return;
      // Partida nova ou primeiro lance desfeito (a peça pode ainda estar fora do lugar):
      // mantém a calibração até um quadro bater inteiro com a posição.
      restart();
      stale = ready;
    },

    /**
     * Lado das brancas num quadro sem orientação.
     * @param {Float32Array} net probabilidades [64, 3] lidas com orientCorners(cantos, 0)
     * @returns {{whiteEdge: number, confidence: number}|null}
     */
    whiteSide(net) {
      if (!expected) return null;
      const colors = Array.from({ length: 64 }, (_, s) => argmax3(net, s));
      const scores = [0, 1, 2, 3].map((k) => rotateToEdge(colors, k).filter((c, s) => c === expected[s]).length);
      const [first, second] = [...scores].sort((a, b) => b - a);
      if (first < MIN_SIDE_MATCH || first - second < MIN_SIDE_MARGIN) return null;
      return { whiteEdge: scores.indexOf(first), confidence: Math.min((first - second) / 32, 1) };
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
      if (stale && differences(net, expected) === 0) {
        pending.push(samples);
        if (pending.length >= CALIBRATION_FRAMES) {
          calibration = calibrate(pending, expected) ?? calibration;
          restart();
          stale = false;
        }
      }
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
