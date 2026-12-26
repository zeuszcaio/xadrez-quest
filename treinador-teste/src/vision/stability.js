// O que vale a pena ler num quadro (interfaces v5): só se descarta o que está borrado de
// verdade ou quase todo coberto. Cabeça em movimento, sozinha, não descarta.
import { applyH } from './homography.js';
import { sample } from './image.js';

const CHANGE = 22; // níveis de cinza que uma casa muda quando algo passa por cima
const BLOB = 3;    // casas vizinhas escondidas que já são mão, não peça
const SETTLE = 5;  // leituras até uma casa escondida solta passar a ser o normal dela

/** Cinza em volta do centro (onde fica a peça) e nos quatro cantos (onde o tabuleiro aparece). */
export function readCells(gray, h) {
  const cells = [];
  for (let c = 0; c < 64; c++) {
    const i = c % 8, j = c >> 3;
    let center = 0;
    for (const u of [0.25, 0.5, 0.75]) for (const v of [0.25, 0.5, 0.75]) center += sample(gray, ...applyH(h, [i + u, j + v])) / 9;
    const corners = [[0.11, 0.11], [0.89, 0.11], [0.11, 0.89], [0.89, 0.89]]
      .map(([u, v]) => sample(gray, ...applyH(h, [i + u, j + v])));
    const [x, y] = applyH(h, [i + 0.5, j + 0.5]);
    const outside = x < 0 || y < 0 || x > gray.width - 1 || y > gray.height - 1;
    cells.push({ i, j, light: (i + j) % 2 === 0, center, corners, outside });
  }
  const mid = (c) => c.corners.slice().sort((a, b) => a - b).slice(1, 3).reduce((s, v) => s + v / 2, 0);
  const median = (light) => cells.filter((c) => c.light === light).map(mid).sort((a, b) => a - b)[16];
  const light = median(true), dark = median(false);
  const threshold = (light + dark) / 2, margin = 0.15 * (light - dark);
  for (const c of cells) {
    c.seen = c.corners.filter((v) => (c.light ? v > threshold + margin : v < threshold - margin)).length;
  }
  return { cells, contrast: light - dark };
}

/**
 * Casas cobertas (índices 0 = a8): não se vê o fundo em pelo menos 3 cantos e, havendo
 * referência, a casa mudou. Uma peça parada ou recém-movida deixa os cantos à mostra.
 */
export function occludedCells({ cells }, reference, suspects = []) {
  let changed = () => true;
  if (reference) {
    const diff = cells.map((c, k) => c.center - reference[k]);
    // claras e escuras mudam de forma diferente com a exposição: cada cor com a sua correção
    const exposure = [true, false].map((light) => diff.filter((d, k) => cells[k].light === light).sort((a, b) => a - b)[16]);
    changed = (k) => Math.abs(diff[k] - exposure[cells[k].light ? 0 : 1]) >= CHANGE;
  }
  const hidden = cells.map((c, k) => c.seen <= 1 && changed(k));
  const around = (k) => [k - 8, k + 8, k % 8 ? k - 1 : -1, k % 8 < 7 ? k + 1 : -1].filter((n) => n >= 0 && n < 64);
  // Uma peça alta esconde os cantos de uma ou duas casas soltas; mão e braço formam uma mancha.
  // vizinhas na diagonal também contam: uma mão cinza esconde só as casas de uma das cores
  const near = (k) => cells.map((c, n) => n).filter((n) => n !== k && Math.abs((n % 8) - (k % 8)) <= 1 && Math.abs((n >> 3) - (k >> 3)) <= 1);
  const size = (start, seen) => { seen.add(start); for (const n of near(start)) if (hidden[n] && !seen.has(n)) size(n, seen); return seen.size; };
  suspects.push(...cells.map((c, k) => k).filter((k) => hidden[k]));
  const blob = hidden.map((h, k) => h && size(k, new Set()) >= BLOB);
  if (!reference) return cells.map((c, k) => k).filter((k) => blob[k]);
  // a borda da mão cobre casas só em parte: as vizinhas que também mudaram vão junto
  return cells.map((c, k) => k).filter((k) => blob[k] || (changed(k) && cells[k].seen <= 2
    && around(k).some((n) => blob[n])));
}

export const squareName = (k) => 'abcdefgh'[k % 8] + (8 - (k >> 3));

/**
 * Largura, em pixels, da passagem entre uma casa clara e uma escura, na direção pior
 * (o borrão de movimento só alarga as bordas atravessadas por ele).
 */
export function blurWidth(gray, h, contrast) {
  const width = (flip) => {
    const steps = [];
    for (let j = 0; j < 8; j++) for (let i = 1; i < 8; i++) {
      const [a, b] = [[i - 0.4, j + 0.15], [i + 0.4, j + 0.15]].map(([u, v]) => applyH(h, flip ? [v, u] : [u, v]));
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(4, Math.round(length));
      let best = 0, prev = sample(gray, ...a);
      for (let k = 1; k <= n; k++) {
        const v = sample(gray, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
        best = Math.max(best, Math.abs(v - prev) / (length / n));
        prev = v;
      }
      steps.push(best);
    }
    steps.sort((x, y) => x - y);
    // terço de cima: ignora as bordas escondidas por peças
    return contrast / Math.max(1e-3, steps[Math.floor(steps.length * 0.65)]);
  };
  return Math.max(width(false), width(true));
}

const BLUR = 0.45;      // borda mais larga que isto (em casas) é borrão de verdade: o Modelo lê bem até meia casa
const FADE = 0.55;      // contraste abaixo desta fração do normal: borrão forte
const COVERED = 40;     // casas cobertas acima disto: não sobra o que ler

/** Avalia cada quadro alinhado: casas cobertas e se vale a pena ler. */
export function createQuality() {
  let reference = null, contrast = 0;
  const age = new Array(64).fill(0); // leituras seguidas em que a casa parece escondida

  return {
    reset() { reference = null; contrast = 0; age.fill(0); },
    update(gray, h, side) {
      const read = readCells(gray, h);
      const suspects = [];
      const found = occludedCells(read, reference, suspects);
      // casa fora da imagem também não dá para ler
      const occluded = read.cells.map((c, k) => k).filter((k) => read.cells[k].outside || found.includes(k));
      // a luz muda: o contraste "normal" cede devagar
      contrast = Math.max(read.contrast, contrast * 0.97);
      const sharp = read.contrast >= Math.max(15, FADE * contrast)
        && blurWidth(gray, h, read.contrast) <= BLUR * side;
      const stable = sharp && occluded.length <= COVERED;
      // cada casa à vista renova a sua referência: uma casa presa como coberta não envelhece as outras
      if (stable && (reference || !occluded.length)) {
        // casa escondida solta só vira referência se persistir: assim a mão que chega aos poucos não é absorvida
        reference = read.cells.map((c, k) => {
          age[k] = suspects.includes(k) ? age[k] + 1 : 0;
          return occluded.includes(k) || (reference && age[k] && age[k] < SETTLE) ? reference[k] : c.center;
        });
      }
      return { stable, occluded: occluded.map(squareName) };
    },
  };
}

const MOVED = 22;  // níveis de cinza que uma amostra muda quando algo se mexe ali
const PART = 0.2;  // fração das amostras da casa que precisa ter mudado
const SLACK = 0.09; // casas: folga para o erro de alinhamento
const QUIET = 2;   // leituras calmas seguidas para dizer que a mão saiu

/**
 * 25 amostras de cinza por casa, já no plano do tabuleiro (a cabeça mexer quase não muda nada),
 * cada uma com a faixa de tons ao redor, para um alinhamento um pouco torto não contar.
 */
function signature(gray, h) {
  return Array.from({ length: 64 }, (_, k) => Array.from({ length: 25 }, (_, n) => {
    const u = (k % 8) + 0.16 + 0.17 * (n % 5), v = (k >> 3) + 0.16 + 0.17 * (n / 5 | 0);
    const around = [[0, 0], [-SLACK, -SLACK], [SLACK, -SLACK], [-SLACK, SLACK], [SLACK, SLACK]]
      .map(([du, dv]) => sample(gray, ...applyH(h, [u + du, v + dv])));
    return [around[0], Math.min(...around), Math.max(...around)];
  }));
}

/** Casas que mudaram entre duas assinaturas, descontada a exposição (por cor de casa). */
function changedCells(a, b) {
  const light = (k) => ((k % 8) + (k >> 3)) % 2 === 0;
  const means = a.map((cell, k) => cell.reduce((s, v, n) => s + v[0] - b[k][n][0], 0) / cell.length);
  const exposure = [true, false].map((l) => means.filter((_, k) => light(k) === l).sort((x, y) => x - y)[16]);
  return a.map((cell, k) => {
    const e = exposure[light(k) ? 0 : 1];
    const out = cell.filter(([v], n) => v - e > b[k][n][2] + MOVED || v - e < b[k][n][1] - MOVED).length;
    return out >= PART * cell.length;
  });
}

/** Só as manchas de BLOB casas vizinhas ou mais: mão e braço, não uma peça sozinha. */
function blobs(flags) {
  const out = new Set(), seen = new Set();
  for (let k = 0; k < 64; k++) {
    if (!flags[k] || seen.has(k)) continue;
    const blob = [k];
    seen.add(k);
    for (const c of blob) for (let n = 0; n < 64; n++) {
      if (flags[n] && !seen.has(n) && Math.abs((n % 8) - (c % 8)) <= 1 && Math.abs((n >> 3) - (c >> 3)) <= 1) { seen.add(n); blob.push(n); }
    }
    if (blob.length >= BLOB) for (const c of blob) out.add(c);
  }
  return out;
}

/**
 * Por onde a mão passou. `update` devolve {state: 'none'|'over'|'left', squares}: `left` sai uma
 * vez, no primeiro momento calmo, com as casas por onde passou e as que ficaram diferentes.
 */
export function createHandWatch() {
  let previous = null, calm = null, quiet = 0;
  const touched = new Set();
  const report = (state) => ({ state, squares: [...touched].sort((a, b) => a - b).map(squareName) });

  return {
    reset() { previous = calm = null; quiet = 0; touched.clear(); },
    /** Quadro que não dá para comparar (sem tabuleiro ou borrado): mantém o estado. */
    hold() { return report(touched.size ? 'over' : 'none'); },
    update(gray, h, occluded) {
      const now = signature(gray, h);
      const moving = previous ? changedCells(now, previous) : new Array(64).fill(false);
      previous = now;
      // casa fora da imagem não é mão
      const inside = (k) => {
        const [x, y] = applyH(h, [(k % 8) + 0.5, (k >> 3) + 0.5]);
        return x >= 0 && y >= 0 && x <= gray.width - 1 && y <= gray.height - 1;
      };
      const hand = blobs(moving.map((m, k) => inside(k) && (m || occluded.includes(squareName(k)))));
      if (hand.size) {
        quiet = 0;
        for (const k of hand) touched.add(k);
        return report('over');
      }
      if (!touched.size) { calm = now; return report('none'); }
      if (++quiet < QUIET) return report('over');
      if (calm) changedCells(now, calm).forEach((c, k) => { if (c) touched.add(k); });
      calm = now;
      const left = report('left');
      touched.clear();
      return left;
    },
  };
}
