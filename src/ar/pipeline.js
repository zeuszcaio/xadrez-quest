// Leva os quadros da câmera à Visão e ao Modelo (interfaces v3.3, "Fila de quadros"):
// cada um tem no máximo um quadro em mãos; o que chega enquanto estão ocupados é ignorado.

// Enquanto o módulo Visão não sai, o substituto só devolve os cantos marcados à mão.
export const VISION_URL = new URL('./vision-stub.js', import.meta.url);
const MODEL_URL = new URL('../model/worker.js', import.meta.url);

const STUCK_MS = 5000;
const MIN_INTERVAL_MS = 150; // não vale esquentar o óculos com mais quadros que isso

export function createPipeline({ camera, onCorners, onReading, onStatus }) {
  let frameId = 0;
  let lastSent = 0;
  let sizes = new Map(); // frameId -> [largura, altura] dos quadros recentes
  const status = { model: 'carregando', vision: 'ok', ms: null };
  let reference = null; // última Position confirmada, para o Modelo (interfaces v4.1)

  const peers = {
    vision: { url: VISION_URL, worker: null, since: 0, ready: true },
    model: { url: MODEL_URL, worker: null, since: 0, ready: false },
  };

  function start(name) {
    const peer = peers[name];
    peer.worker?.terminate();
    peer.since = 0;
    peer.ready = name === 'vision';
    peer.worker = new Worker(peer.url, { type: 'module' });
    peer.worker.onmessage = ({ data }) => receive(name, data);
    if (name === 'model' && reference) peer.worker.postMessage(reference);
    peer.worker.onerror = (event) => {
      status[name] = `falhou: ${event.message ?? 'erro no worker'}`;
      peer.since = 0;
      onStatus(status);
    };
  }

  function receive(name, message) {
    const peer = peers[name];
    if (message.type === 'frameDone') peer.since = 0;
    else if (message.type === 'boardCorners') {
      // onCorners pode marcar o quadro como instável antes de ele chegar ao Modelo.
      onCorners(message, sizes.get(message.frameId));
      peers.model.worker.postMessage(message);
    } else if (message.type === 'boardReading') {
      status.ms = message.ms ?? status.ms;
      onReading(message);
    } else if (message.type === 'modelReady') {
      peer.ready = true;
      status.model = 'pronto';
      onStatus(status);
    } else if (message.type === 'modelError') {
      status.model = `falhou: ${message.message}`;
      onStatus(status);
    }
  }

  start('vision');
  start('model');

  return {
    status,

    /** Chamar a cada quadro de tela; só envia quando a Visão está livre. */
    async tick() {
      const now = performance.now();
      for (const [name, peer] of Object.entries(peers)) {
        if (peer.since && now - peer.since > STUCK_MS) start(name);
      }
      const { vision, model } = peers;
      if (vision.since || now - lastSent < MIN_INTERVAL_MS || !camera.source) return;
      lastSent = now;
      vision.since = now;
      const toModel = model.ready && !model.since;
      if (toModel) model.since = now;
      const { width, height } = camera;
      let bitmaps;
      try {
        bitmaps = await Promise.all(
          (toModel ? [vision, model] : [vision]).map(() => createImageBitmap(camera.source)),
        );
      } catch {
        vision.since = 0; // o quadro foi fechado no meio da cópia; tenta no próximo
        if (toModel) model.since = 0;
        return;
      }
      frameId++;
      sizes.set(frameId, [width, height]);
      if (sizes.size > 30) sizes.delete(sizes.keys().next().value);
      (toModel ? [model, vision] : [vision]).forEach((peer) => {
        const image = bitmaps.pop();
        peer.worker.postMessage({ type: 'frame', frameId, t: now, width, height, image }, [image]);
      });
    },

    /** Posição confirmada do modo partida: referência para a leitura de cor. */
    position(message) {
      reference = message;
      peers.model.worker.postMessage(message);
    },

    /** Comandos cujo dono é a Visão (setCorners, setWhiteSide, recalibrate). */
    command(message) {
      peers.vision.worker.postMessage(message);
    },
  };
}
