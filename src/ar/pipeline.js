// Takes camera frames to Vision and the Model (interfaces v3.3, "Frame queue"):
// each holds at most one frame; what arrives while they are busy is ignored.

const VISION_URL = new URL('../vision/worker.js', import.meta.url);
const MODEL_URL = new URL('../model/worker.js', import.meta.url);

const STUCK_MS = 5000;
const MIN_INTERVAL_MS = 150; // not worth heating the headset with more frames than this
const WAIT_MODEL_MS = 600;   // how long sending waits for the Model to be free before sending to Vision only

export function createPipeline({ camera, prior, onCorners, onWhiteSide, onReading, onStatus }) {
  let frameId = 0;
  let lastSent = 0;
  const status = { model: 'carregando', vision: 'ok', ms: null };
  const kept = new Map(); // frameId -> copy of the frame given to the Model, for diagnostics
  let reference = null; // last confirmed Position, for the Model (interfaces v4.1)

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
      // The page may replace the corners with the calibration's before the Model gets them.
      peers.model.worker.postMessage(onCorners(message) ?? message);
    } else if (message.type === 'whiteSide') {
      onWhiteSide(message);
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

    /** Call on every screen frame; only sends when Vision is free. */
    async tick() {
      const now = performance.now();
      for (const [name, peer] of Object.entries(peers)) {
        if (peer.since && now - peer.since > STUCK_MS) start(name);
      }
      const { vision, model } = peers;
      if (vision.since || now - lastSent < MIN_INTERVAL_MS || !camera.source) return;
      // A frame for Vision alone while the Model finishes would leave it busy when the Model
      // became free, and the next reading would be delayed by a whole cycle.
      if (model.ready && model.since && now - lastSent < WAIT_MODEL_MS) return;
      lastSent = now;
      vision.since = now;
      const toModel = model.ready && !model.since;
      if (toModel) model.since = now;
      const { width, height } = camera;
      let bitmaps;
      try {
        bitmaps = await Promise.all(
          (toModel ? [vision, model, 'diagnóstico'] : [vision]).map(() => createImageBitmap(camera.source)),
        );
      } catch {
        vision.since = 0; // the frame was closed in the middle of the copy; try on the next one
        if (toModel) model.since = 0;
        return;
      }
      frameId++;
      if (toModel) {
        kept.set(frameId, bitmaps.pop());
        if (kept.size > 3) {
          const [old, image] = kept.entries().next().value;
          image.close();
          kept.delete(old);
        }
      }
      const expected = prior?.(frameId, now, width, height);
      if (expected) vision.worker.postMessage(expected);
      (toModel ? [model, vision] : [vision]).forEach((peer) => {
        const image = bitmaps.pop();
        peer.worker.postMessage({ type: 'frame', frameId, t: now, width, height, image }, [image]);
      });
    },

    /** The frame the Model read; whoever takes it becomes the owner (and closes it). */
    takeFrame(id) {
      const image = kept.get(id);
      kept.delete(id);
      return image;
    },

    /** Confirmed position of game mode: reference for color reading. */
    position(message) {
      reference = message;
      peers.model.worker.postMessage(message);
    },

    /** Commands owned by Vision (setCorners, setWhiteSide, recalibrate). */
    command(message) {
      peers.vision.worker.postMessage(message);
    },
  };
}
