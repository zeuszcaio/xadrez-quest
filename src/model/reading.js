// Saída do modelo [64, 13] -> BoardReading (interfaces, item 4).
// Classe 0 = casa vazia; 1..12 na ordem abaixo (igual a ml/render.py).
export const CLASSES = [null, 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];

export function boardReading(probs, frameId, t) {
  const squares = Array.from({ length: 64 }, (_, s) => {
    let best = 0;
    for (let c = 1; c < CLASSES.length; c++) {
      if (probs[s * CLASSES.length + c] > probs[s * CLASSES.length + best]) best = c;
    }
    return { piece: CLASSES[best], p: probs[s * CLASSES.length + best] };
  });
  return { type: 'boardReading', frameId, t, squares };
}
