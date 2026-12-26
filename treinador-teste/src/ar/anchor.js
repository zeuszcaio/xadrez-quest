// Âncora do tabuleiro (WebXR Anchors). No Quest ela pode ser persistente: o identificador
// guardado devolve o mesmo lugar em outra sessão (até 8 por site, fora da navegação privada).
// Sem suporte, o tabuleiro fica fixo no espaço só enquanto a sessão durar.
import * as THREE from '../../vendor/three.module.js';

export function createBoardAnchor(session) {
  const matrix = new THREE.Matrix4(); // âncora -> espaço de referência
  let anchor = null;
  let wanted = null; // pose à espera de um quadro XR para virar âncora
  let placed = false;
  let status = 'sem tabuleiro';
  let onHandle = null;

  return {
    matrix,
    get placed() { return placed; },
    get status() { return status; },

    /** Fixa no centro do tabuleiro, girada `angle` em torno da vertical. */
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

    /** O óculos recentrou o espaço. A âncora se corrige sozinha; sem ela, corrige-se aqui. */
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

    /** A cada quadro XR. Devolve false quando o aparelho não sabe onde a âncora está. */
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
