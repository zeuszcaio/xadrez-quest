// Estado do modo partida: calibra na posição conhecida e junta a calibração com o
// classificador treinado. O classificador pesa mais: sozinha, a calibração erra muito quando a
// cabeça muda de lugar.
import { calibrate, predictColors, samplePixels } from './color.js';

const CALIBRATION_FRAMES = 3;
const MAX_WRONG_ON_CALIBRATION = 3;
const MAX_CHANGED = 8; // dois lances; acima disso há algo na frente
const MAX_ATTEMPTS = 3; // sem calibração depois disso, segue só com o classificador
const OWN_WEIGHT = 0.4;
const MAX_HIDDEN_TO_CALIBRATE = 4;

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
// Casas cobertas (cor -1) não contam como diferença.
const differences = (probs, colors) => colors.filter((c, s) => c >= 0 && argmax3(probs, s) !== c).length;
const mask = (colors, hidden) => colors.map((c, s) => (hidden.has(s) ? -1 : c));

export const squareIndex = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

/**
 * @param {object} [options]
 * @param {object|null} [options.saved] calibração de antes (mesma partida, página recarregada)
 * @param {(calibration) => void} [options.save]
 */
export function createColorReader({ saved = null, save = () => {} } = {}) {
  let expected = null; // cores da última posição confirmada
  let calibration = saved;
  let hiddenWhileCalibrating = new Set();
  let pending = [];
  let attempts = 0;
  let ready = saved !== null;
  // Calibração antiga (ou posição voltou ao começo): refazer quando um quadro bater inteiro.
  let stale = ready;

  const restart = () => { pending = []; attempts = 0; hiddenWhileCalibrating = new Set(); };
  const calibrateNow = (colors) => {
    const next = calibrate(pending, mask(colors, hiddenWhileCalibrating));
    restart();
    return next;
  };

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

    /** Calibração guardada que chegou depois de criado o leitor. */
    restore(previous) {
      if (calibration || !previous) return;
      calibration = previous;
      ready = true;
      stale = true;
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
     * @param {string[]} [occluded] casas cobertas neste quadro
     * @returns {Float32Array|null} null = descartar (calibrando ou tabuleiro coberto)
     */
    read(rgba, width, height, corners, net, occluded = []) {
      if (!expected) return null;
      const hidden = new Set(occluded.map(squareIndex));
      const known = mask(expected, hidden);
      const samples = samplePixels(rgba, width, height, corners);
      const collect = () => {
        pending.push(samples);
        hidden.forEach((i) => hiddenWhileCalibrating.add(i));
        return pending.length >= CALIBRATION_FRAMES;
      };
      if (stale && hidden.size <= MAX_HIDDEN_TO_CALIBRATE && differences(net, known) === 0 && collect()) {
        const next = calibrateNow(expected);
        if (next) {
          calibration = next;
          save(calibration);
        }
        stale = false;
      }
      if (!ready) {
        // Só entra quadro em que o classificador concorda, no geral, com a posição conhecida.
        if (hidden.size > MAX_HIDDEN_TO_CALIBRATE || differences(net, known) > MAX_CHANGED) return null;
        if (!collect()) return null;
        const tried = attempts + 1;
        const candidate = calibrateNow(expected);
        attempts = tried;
        if (candidate && differences(predictColors(samples, candidate), known) <= MAX_WRONG_ON_CALIBRATION) {
          calibration = candidate;
          save(calibration);
        }
        ready = calibration !== null || attempts >= MAX_ATTEMPTS;
        if (!ready) return null;
      }
      const own = calibration && predictColors(samples, calibration);
      const probs = own ? net.map((v, i) => v * (1 - OWN_WEIGHT) + own[i] * OWN_WEIGHT) : Float32Array.from(net);
      if (differences(probs, known) > MAX_CHANGED) return null;
      // Coberta: pColor 0, e o Xadrez mantém o último valor confirmado.
      hidden.forEach((i) => probs.fill(0, i * 3, i * 3 + 3));
      return probs;
    },
  };
}
