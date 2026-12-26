// Espaço único do Modelo: guarda um quadro até chegar o BoardCorners do mesmo frameId
// (interfaces, "Fila de quadros"). Não depende do navegador nem do ONNX.

/**
 * @param {object} options
 * @param {(frame, corners) => Promise<object>} options.read devolve a BoardReading
 * @param {(message) => void} options.post
 */
export function createFrameSlot({ read, post, timeoutMs = 500, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let held = null; // quadro à espera dos cantos
  let timer = null;
  let lastCorners = null; // cantos que chegaram antes do quadro
  let busy = false;

  const done = (frameId, dropped) => post({ type: 'frameDone', from: 'model', frameId, dropped });

  function release() {
    clearTimer(timer);
    const frame = held;
    held = null;
    return frame;
  }

  function discard(frame) {
    frame.image.close();
    done(frame.frameId, true);
  }

  async function match(corners) {
    const frame = release();
    if (!corners.corners || !corners.oriented) {
      discard(frame);
      return;
    }
    busy = true;
    let dropped = true;
    try {
      post(await read(frame, corners));
      dropped = false;
    } catch (error) {
      post({ type: 'modelError', frameId: frame.frameId, message: String(error?.message ?? error) });
    } finally {
      busy = false;
      frame.image.close();
      done(frame.frameId, dropped);
    }
  }

  return {
    async frame(frame) {
      if (busy) return discard(frame); // a Câmera não deveria enviar, mas não acumula
      if (held) discard(release());
      held = frame;
      if (lastCorners?.frameId === frame.frameId) return match(lastCorners);
      if (lastCorners?.frameId > frame.frameId) return discard(release());
      timer = setTimer(() => discard(release()), timeoutMs);
      return undefined;
    },

    async corners(corners) {
      lastCorners = corners;
      if (!held || corners.frameId < held.frameId) return undefined;
      if (corners.frameId > held.frameId) return discard(release());
      return match(corners);
    },
  };
}
