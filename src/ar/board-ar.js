// Tabuleiro no AR: os 4 toques da calibração, a âncora, a pose da cabeça em relação a ela e o
// contorno desenhado sobre o tabuleiro real (para conferir o alinhamento a olho).
import * as THREE from '../../vendor/three.module.js';
import { createBoardAnchor } from './anchor.js';
import { boardCorners3D, boardFromTouches } from './calibration.js';
import { createHintArrow } from './hint-arrow.js';

const STORAGE = 'xq-calibracao';
const STEPS = ['a1 (canto das brancas, à esquerda)', 'h1 (canto das brancas, à direita)', 'h8 (em frente ao h1)', 'a8 (em frente ao a1)'];

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE));
    return data?.handle && data.board?.size > 0 ? data : null;
  } catch {
    return null;
  }
}

export function createBoardAR({ session, scene, tracking, getHint = () => null }) {
  const anchor = createBoardAnchor(session);
  let handle = load()?.handle ?? null;
  let touches = null; // pontos já tocados, enquanto marca
  let problem = '';
  let tracked = false;

  const dots = [0, 1, 2, 3].map(() => {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.007), new THREE.MeshBasicMaterial({ color: 0xff3b81 }));
    dot.visible = false;
    scene.add(dot);
    return dot;
  });
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)),
    new THREE.LineBasicMaterial({ color: 0x3ddc84 }),
  );
  outline.visible = outline.frustumCulled = false;
  outline.matrixAutoUpdate = false;
  scene.add(outline);
  const arrow = createHintArrow(scene);

  function save() {
    const state = tracking.calibration?.state;
    if (handle && state) localStorage.setItem(STORAGE, JSON.stringify({ handle, board: state.board, camera: state.camera }));
  }

  const stored = load();
  if (stored) {
    anchor.restore(stored.handle).then((ok) => {
      if (ok && !touches) tracking.start(stored.board, stored.camera);
      else if (!ok) problem = 'Não achei a calibração salva neste lugar. Calibre de novo.';
    });
  }

  return {
    save,
    get marking() { return touches !== null; },
    get tracked() { return tracked; },

    /** Texto para o painel enquanto marca, ou o aviso pendente. */
    message() {
      if (touches) return `Toque o canto ${touches.length + 1} de 4 com a ponta do controle ou o indicador: ${STEPS[touches.length]}`;
      return problem;
    },

    toggleMarking() {
      problem = '';
      touches = touches ? null : [];
      dots.forEach((dot) => { dot.visible = false; });
    },

    /** Um toque em `point` (espaço de referência). Devolve false se não estava marcando. */
    touch(point) {
      if (!touches) return false;
      dots[touches.length].position.copy(point);
      dots[touches.length].visible = true;
      touches.push(point.toArray());
      if (touches.length < 4) return true;
      const { board, reason } = boardFromTouches(touches);
      touches = null;
      dots.forEach((dot) => { dot.visible = false; });
      if (!board) {
        problem = reason;
        return true;
      }
      const camera = tracking.calibration?.state.camera ?? load()?.camera;
      const previous = handle;
      handle = null;
      localStorage.removeItem(STORAGE);
      if (previous) session.deletePersistentAnchor?.(previous).catch(() => {});
      anchor.place(board, (created) => { handle = created; save(); });
      tracking.start({ x: 0, y: 0, z: 0, angle: 0, size: board.size }, camera);
      return true;
    },

    update(time, frame, space) {
      tracked = anchor.placed && !!tracking.calibration && anchor.update(frame, space);
      const viewer = tracked && frame.getViewerPose(space);
      if (viewer) {
        const head = new THREE.Matrix4().fromArray(viewer.transform.matrix).premultiply(anchor.matrix.clone().invert());
        const position = new THREE.Vector3(), rotation = new THREE.Quaternion();
        head.decompose(position, rotation, new THREE.Vector3());
        tracking.poses.add(time, position.toArray(), rotation.toArray());
      }
      outline.visible = tracked;
      if (tracked) {
        const { board } = tracking.calibration.state;
        const attribute = outline.geometry.attributes.position;
        boardCorners3D(board).forEach((c, i) => attribute.setXYZ(i, ...c));
        attribute.needsUpdate = true;
        outline.matrix.copy(anchor.matrix);
      }
      // Sem a seta se o tabuleiro saiu do lugar (a casa seria outra) ou enquanto recalibra.
      arrow.update(tracked && !touches && !tracking.moved ? tracking.calibration.state.board : null, getHint(), anchor.matrix);
    },
  };
}
