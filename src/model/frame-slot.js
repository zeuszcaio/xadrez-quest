// The Model's single slot: keeps a frame until the BoardCorners with the same frameId arrives
// (interfaces, "Frame queue"). Depends neither on the browser nor on ONNX.

/**
 * @param {object} options
 * @param {(frame, corners) => Promise<object|null>} options.read returns the BoardReading or null
 * @param {(message) => void} options.post
 */
export function createFrameSlot({ read, post, timeoutMs = 500, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let held = null; // frame waiting for the corners
  let timer = null;
  let lastCorners = null; // corners that arrived before the frame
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
    if (!corners.corners || corners.stable === false) {
      discard(frame);
      return;
    }
    busy = true;
    let dropped = true;
    try {
      const reading = await read(frame, corners); // null: nothing to report on this frame
      if (reading) {
        post(reading);
        dropped = false;
      }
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
      if (busy) return discard(frame); // the Camera should not send it, but do not accumulate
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
