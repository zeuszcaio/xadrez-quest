// Saída do modelo -> BoardReading (interfaces v4, item 4).
// Modelo de cor [64, 3]: vazia, branca, preta. O tipo fica null.
// Modelo de tipo [64, 13]: vazia e depois 1..12 na ordem de CLASSES (igual a ml/render.py).
export const CLASSES = [null, 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];
export const COLORS = [null, 'w', 'b'];

function argmax(values, from, count) {
  let best = 0;
  for (let c = 1; c < count; c++) if (values[from + c] > values[from + best]) best = c;
  return best;
}

export function boardReading(probs, frameId, t) {
  const classes = probs.length / 64;
  const squares = Array.from({ length: 64 }, (_, s) => {
    const at = s * classes;
    if (classes === COLORS.length) {
      const c = argmax(probs, at, classes);
      return { color: COLORS[c], pColor: probs[at + c], piece: null, p: 0 };
    }
    const best = argmax(probs, at, classes);
    let white = 0;
    let black = 0;
    for (let c = 1; c <= 6; c++) {
      white += probs[at + c];
      black += probs[at + c + 6];
    }
    const sums = [probs[at], white, black];
    const c = argmax(sums, 0, 3);
    return { color: COLORS[c], pColor: Math.min(sums[c], 1), piece: CLASSES[best], p: probs[at + best] };
  });
  return { type: 'boardReading', frameId, t, squares };
}
