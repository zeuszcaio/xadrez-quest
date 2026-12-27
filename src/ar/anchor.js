// Board anchor (WebXR Anchors). On the Quest it can be persistent: the stored
// identifier gives back the same place in another session (up to 8 per site, outside private browsing).
// Without support, the board stays fixed in space only while the session lasts.
import * as THREE from '../../vendor/three.module.js';

export function createBoardAnchor(session) {
  const matrix = new THREE.Matrix4(); // anchor -> reference space
  let anchor = null;
  let wanted = null; // pose waiting for an XR frame to become an anchor
  let placed = false;
  let status = 'sem tabuleiro';
  let onHandle = null;

  return {
    matrix,
    get placed() { return placed; },
    get status() { return status; },

    /** Pins at the center of the board, rotated `angle` around the vertical. */
    place({ x, y, z, angle }, save) {
      const position = new THREE.Vector3(x, y, z);
      const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
      matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1));
      anchor?.delete();
      anchor = null;
      wanted = { position, rotation };
      placed = true;
      status = 'fixo só nesta sessão';
      onHandle = save;
    },

    /** The headset recentered the space. The anchor corrects itself; without it, correct here. */
    recenter(transform) {
      if (!anchor && transform) matrix.premultiply(new THREE.Matrix4().fromArray(transform.inverse.matrix));
    },

    async restore(handle) {
      if (!handle || !session.restorePersistentAnchor) return false;
      try {
        anchor = await session.restorePersistentAnchor(handle);
        placed = true;
        status = 'âncora restaurada';
        return true;
      } catch {
        return false;
      }
    },

    async forget(handle) {
      anchor?.delete();
      anchor = null;
      placed = false;
      status = 'sem tabuleiro';
      if (handle) await session.deletePersistentAnchor?.(handle).catch(() => {});
    },

    /** On every XR frame. Returns false when the device does not know where the anchor is. */
    update(frame, space) {
      if (wanted && frame.createAnchor) {
        const { position, rotation } = wanted;
        wanted = null;
        const save = onHandle;
        frame.createAnchor(new XRRigidTransform(position, rotation), space).then(async (created) => {
          anchor = created;
          status = 'âncora criada';
          if (!created.requestPersistentHandle) return;
          const handle = await created.requestPersistentHandle();
          status = 'âncora salva';
          save?.(handle);
        }).catch(() => { status = 'este navegador não guardou a âncora'; });
      }
      if (!anchor) return placed;
      const pose = frame.getPose(anchor.anchorSpace, space);
      if (pose) matrix.fromArray(pose.transform.matrix);
      return !!pose;
    },
  };
}
