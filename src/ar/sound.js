// Bipes: um curto e agudo quando um lance é confirmado, dois graves quando a sequência se perde,
// três iguais no lance inválido.
const KEY = 'xq-som';

export function createSound(storage = globalThis.localStorage) {
  let context = null;
  let enabled = storage?.getItem(KEY) !== 'desligado';
  let plies = null; // lances da última posição vista; null = ainda nenhuma
  let lost = false;
  let invalid = null; // lance inválido em aviso, para tocar uma vez só

  function tone(frequency, start, length) {
    const at = context.currentTime + start;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.2, at + 0.01);
    gain.gain.linearRampToValueAtTime(0, at + length);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(at);
    oscillator.stop(at + length);
  }

  function play(kind) {
    if (!enabled || !context) return;
    if (kind === 'move') tone(880, 0, 0.12);
    else if (kind === 'invalid') for (const start of [0, 0.14, 0.28]) tone(440, start, 0.09);
    else { tone(220, 0, 0.18); tone(165, 0.22, 0.25); }
  }

  return {
    get enabled() { return enabled; },
    /** Chamar num toque ou clique do usuário: o navegador só libera o áudio assim. */
    unlock() {
      const Audio = globalThis.AudioContext;
      if (!context && Audio) context = new Audio();
      context?.resume?.();
    },
    toggle() {
      enabled = !enabled;
      storage?.setItem(KEY, enabled ? 'ligado' : 'desligado');
      play('move');
    },
    /** Position do modo partida. Devolve o som que tocaria: 'move', 'lost', 'invalid' ou null. */
    position(message) {
      const count = message.history.length;
      const wrong = message.invalid ? message.invalid.from + message.invalid.to : null;
      const kind = message.lost && !lost ? 'lost' : wrong && wrong !== invalid ? 'invalid'
        : plies !== null && count > plies && !message.lost ? 'move' : null;
      invalid = wrong;
      lost = !!message.lost;
      plies = count;
      if (kind) play(kind);
      return kind;
    },
  };
}
