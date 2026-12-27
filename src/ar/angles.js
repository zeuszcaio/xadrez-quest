// From which angle each reading was made and what went wrong at each angle, for the copyable
// report. The reference is the angle at which the colors were calibrated. No browser dependency.
const STORAGE = 'xq-visada';
const BANDS = [[10, 'até 10°'], [20, '10° a 20°'], [30, '20° a 30°'], [Infinity, 'mais de 30°']];
const KEEP = 40;

const wrap = (deg) => ((deg + 540) % 360) - 180;
const signed = (deg) => `${deg >= 0 ? '+' : ''}${Math.round(deg)}°`;

export function createAngles(storage = globalThis.localStorage) {
  let reference = null;
  try { reference = JSON.parse(storage?.getItem(STORAGE)) ?? null; } catch { /* saved data unreadable */ }
  const frames = new Map(); // frameId -> view
  const bands = BANDS.map(() => ({ readings: 0, moves: 0, problems: 0 }));
  const events = [];
  let current = null, before = null, start = null, unknown = 0;

  const offset = (view) => ({
    side: wrap(view.azimuth - reference.azimuth),
    height: view.elevation - reference.elevation,
  });
  const band = (view) => {
    const { side, height } = offset(view);
    const worst = Math.max(Math.abs(side), Math.abs(height));
    return bands[BANDS.findIndex(([limit]) => worst <= limit)];
  };
  const where = (view) => {
    if (!view || !reference) return 'ângulo desconhecido';
    const { side, height } = offset(view);
    return `lado ${signed(side)}, altura ${signed(height)} da calibração (olhando a ${Math.round(view.elevation)}° do tabuleiro)`;
  };

  return {
    get reference() { return reference; },

    /** BoardCorners already passed through tracking, with `view` when calibrated in AR. */
    corners(message) {
      if (!message.view) return;
      frames.set(message.frameId, message.view);
      if (frames.size > 30) frames.delete(frames.keys().next().value);
    },

    /** Accepted BoardReading. `calibrating`: it is the reading that teaches the colors. */
    reading(message, calibrating, now) {
      start ??= now;
      current = frames.get(message.frameId) ?? null;
      if (!current) { unknown++; return; }
      if (calibrating || !reference) {
        reference = { azimuth: current.azimuth, elevation: current.elevation };
        storage?.setItem(STORAGE, JSON.stringify(reference));
      }
      band(current).readings++;
    },

    /** Game mode Position: notes moves and problems at the angle of the last reading. */
    position(message, now) {
      start ??= now;
      const next = {
        plies: message.history.length, lost: Boolean(message.lost),
        doubt: message.status !== 'confirmed' && !message.lost && !message.invalid,
        invalid: message.invalid ? `${message.invalid.from} → ${message.invalid.to}` : null, corrected: message.corrected?.length ?? 0,
      };
      const old = before;
      before = next;
      if (!old) return;
      const at = current && reference ? band(current) : null;
      const noted = [];
      const note = (text) => {
        if (at) at.problems++;
        noted.push(text);
        events.push(`${Math.round((now - start) / 1000)}s: ${text}. ${where(current)}`);
        if (events.length > KEEP) events.shift();
      };
      const squares = message.uncertain?.length ? ` (casas ${message.uncertain.join(' ')})` : '';
      if (next.lost && !old.lost) note(`perdeu a sequência depois de ${next.plies} lances${squares}`);
      if (next.invalid && next.invalid !== old.invalid) note(`aviso de lance inválido (${next.invalid})`);
      if (next.doubt && !old.doubt) note(`dúvida no lance${message.options?.length ? `: ${message.options.join(' ou ')}` : squares}`);
      if (next.plies < old.plies) note(`lance desfeito (voltou para ${next.plies})`);
      if (next.corrected > old.corrected) note(`casa corrigida à mão (${message.corrected.join(' ')})`);
      if (next.plies > old.plies && at) at.moves += next.plies - old.plies;
      return noted.length ? noted.join('; ') : null;
    },

    report() {
      return [
        'Ângulo em relação ao da calibração das cores (o maior entre lado e altura)',
        reference ? `Calibração: olhando a ${Math.round(reference.elevation)}° do tabuleiro, azimute ${signed(reference.azimuth)}` : 'Calibração: sem ângulo (calibre o tabuleiro no AR)',
        ...BANDS.map(([, name], i) => `${name}: ${bands[i].readings} leituras, ${bands[i].moves} lances, ${bands[i].problems} problemas`),
        ...(unknown ? [`Leituras sem ângulo: ${unknown}`] : []),
        ...(events.length ? ['Problemas:', ...events] : ['Nenhum problema anotado.']),
      ].join('\n');
    },
  };
}
