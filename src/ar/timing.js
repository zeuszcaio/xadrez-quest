// Onde vai o tempo entre o lance e a confirmação, para o relatório copiável. Sem dependência
// do navegador: recebe os instantes dos quadros, as leituras e as posições confirmadas.
const KEEP = 200;   // medidas guardadas de cada tipo
const RECENT = 60;  // leituras guardadas para achar quando o lance apareceu

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const worst = (list) => Math.max(...list);

// FEN -> 64 cores a partir de a8: null, 'w' ou 'b'.
const colors = (fen) => [...fen.split(' ')[0].replaceAll('/', '')].flatMap((ch) => (
  /\d/.test(ch) ? Array(Number(ch)).fill(null) : [ch === ch.toUpperCase() ? 'w' : 'b']));

export function createTiming() {
  const values = { visao: [], leitura: [], modelo: [], intervalo: [], confirmacao: [], leituras: [], motor: [], profundidade: [] };
  let readings = []; // { t, squares }
  let last = null;   // { fen, plies }
  let asked = null;  // { positionId, t } à espera do motor
  const add = (name, v) => { values[name].push(v); if (values[name].length > KEEP) values[name].shift(); };

  return {
    /** BoardCorners recebido em `now`; `t` é o instante do quadro. */
    corners(message, now) { add('visao', now - message.t); },

    reading(message, now) {
      const previous = readings.at(-1);
      add('leitura', now - message.t);
      if (message.ms) add('modelo', message.ms.preprocess + message.ms.inference);
      // Intervalos longos são tabuleiro fora da vista, não o ritmo da leitura.
      if (previous && message.t - previous.t < 2000) add('intervalo', message.t - previous.t);
      readings.push({ t: message.t, squares: message.squares });
      if (readings.length > RECENT) readings.shift();
    },

    /** MoveHint: tempo desde a posição confirmada que o pediu. */
    hint(message, now) {
      if (asked?.positionId !== message.positionId) return;
      add('motor', now - asked.t);
      add('profundidade', message.depth);
      asked = null;
    },

    /** Position do modo partida. Mede quando entra lance novo visto pela câmera. */
    position(message, now) {
      if (message.status !== 'confirmed') return;
      if (asked?.positionId !== message.positionId) asked = { positionId: message.positionId, t: now };
      const next = { fen: message.fen, plies: message.history.length };
      const before = last;
      last = next;
      if (!before || next.plies <= before.plies) return;
      const old = colors(before.fen), now64 = colors(next.fen);
      const changed = now64.map((c, i) => i).filter((i) => now64[i] !== old[i]);
      // Anda para trás enquanto as leituras já mostravam o lance (casa coberta não desmente).
      let first = null, count = 0;
      for (let k = readings.length - 1; k >= 0; k--) {
        const { squares, t } = readings[k];
        if (!changed.every((i) => squares[i].pColor === 0 || squares[i].color === now64[i])) break;
        first = t;
        count++;
      }
      if (first === null) return; // informado à mão: não há o que medir
      add('confirmacao', now - first);
      add('leituras', count);
    },

    /** `cameraMs` é o atraso do vídeo estimado na calibração, se houver. */
    report(cameraMs = null) {
      const line = (name, list, unit = 'ms') => (list.length
        ? `${name}: mediana ${Math.round(median(list))} ${unit}, pior ${Math.round(worst(list))} ${unit} (${list.length})`
        : `${name}: sem medidas`);
      return [
        'Tempo do lance à confirmação',
        cameraMs === null ? 'Atraso da câmera: sem estimativa' : `Atraso da câmera (estimado): ${Math.round(cameraMs)} ms`,
        line('Quadro até a Visão responder', values.visao),
        line('Quadro até a leitura pronta', values.leitura),
        line('  dos quais o modelo', values.modelo),
        line('Entre uma leitura e outra', values.intervalo),
        line('Da 1ª leitura com o lance até confirmar', values.confirmacao),
        line('Leituras usadas para confirmar', values.leituras, 'leituras'),
        line('Motor, do lance confirmado à dica', values.motor),
        line('Profundidade do motor', values.profundidade, 'meios-lances'),
      ].join('\n');
    },
  };
}
